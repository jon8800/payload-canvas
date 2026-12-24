// Form integrations in a real Payload with the memory adapter: the queue, the tries, two servers
// at once, a stopped server, "Send again", who may do what, and keys that never come out.

import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, describe, it, mock } from 'node:test'
import { buildConfig, createLocalReq, getPayload, handleEndpoints, type CollectionConfig, type Payload } from 'payload'

import { memoryAdapter } from '../../plugin/memoryAdapter.test-data'
import { websiteBuilder } from '../../plugin/index'
import { openSecret } from '../../ai/settings'
import { runTool, toolDefinitions, Workspace, type ToolEnv } from '../../ai/tools'
import { builderConfigOf } from '../../live/document'
import { builderMcpTools } from '../../mcp'
import { formBlocks } from '../pageForms'
import { agentIntegrations } from './agents'
import { CONNECTION_SECRET_LABEL } from './connections'
import { backoffMs, deliver, idempotencyKeyOf, processFormDeliveries, SKIP_FORM_INTEGRATIONS_CONTEXT, type Delivery } from './deliveries'
import { slackIntegration, webhookIntegration } from './providers'
import { FormIntegrationError, type FormIntegration } from './types'

const DELIVERIES = 'builder-form-deliveries'
const ATTEMPTS = 'builder-form-delivery-attempts'
const SETTINGS = 'builder-form-integrations'
const SLACK_URL = 'https://hooks.slack.com/services/T000/B000/abcdefghijklmnop4f2a'

const users: CollectionConfig = { slug: 'users', auth: true, fields: [{ name: 'viewer', type: 'checkbox' }] }
const customers: CollectionConfig = { slug: 'customers', auth: true, fields: [] }
const forms: CollectionConfig = {
  slug: 'forms',
  // Public, as the form-builder plugin makes it.
  access: { read: () => true, create: () => true, update: ({ req }) => req.user?.collection === 'users' && !(req.user as { viewer?: boolean }).viewer },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'fields', type: 'blocks', blocks: ['text', 'email', 'checkbox'].map((slug) => ({ slug, fields: [{ name: 'name', type: 'text' }, { name: 'label', type: 'text' }] })) },
  ],
}
const submissions: CollectionConfig = {
  slug: 'form-submissions',
  access: { create: () => true, read: ({ req }) => req.user?.collection === 'users', update: () => false },
  fields: [
    { name: 'form', type: 'relationship', relationTo: 'forms' },
    { name: 'submissionData', type: 'array', fields: [{ name: 'field', type: 'text' }, { name: 'value', type: 'textarea' }] },
  ],
}

/** A service of the site's own, whose answer each test sets. */
const crm: { calls: Array<{ key: string; mapped: Record<string, string>; token: string }>; answer: () => Promise<{ detail?: string }> } = { calls: [], answer: async () => ({}) }
const crmIntegration: FormIntegration = {
  type: 'crm',
  label: 'CRM',
  values: { token: 'crm-token-123456' },
  credentials: [{ name: 'token', label: 'Token', required: true }],
  targets: [{ key: 'email', label: 'Email', kind: 'email', required: true }, { key: 'first', label: 'First name', kind: 'firstName' }],
  send: async ({ mapped, credentials, idempotencyKey }) => {
    crm.calls.push({ key: idempotencyKey, mapped: { ...mapped }, token: credentials.token! })
    return crm.answer()
  },
}

const memory = memoryAdapter()
/** The memory adapter with the unique keys a real database has. */
const adapter: typeof memory.adapter = {
  ...memory.adapter,
  init: (args) => {
    const db = memory.adapter.init(args)
    const create = db.create.bind(db)
    const keys = new Set<string>()
    db.create = async (input) => {
      const key = input.collection === DELIVERIES || input.collection === ATTEMPTS ? `${input.collection}|${String((input.data as { key?: string }).key)}` : null
      if (key && keys.has(key)) throw new Error('unique constraint')
      if (key) keys.add(key)
      return create(input)
    }
    return db
  },
}

let payload: Payload
let server: http.Server
let port: number
const hooks: Array<{ headers: http.IncomingHttpHeaders; body: Record<string, unknown> }> = []
const tokens: Record<string, string> = {}

const rest = (method: string, path: string, who?: string, body?: unknown) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api${path}`, {
      method,
      headers: { ...(who ? { Authorization: `JWT ${tokens[who]}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })
const answer = async (response: Response | Promise<Response>) => (await (await response).json()) as Record<string, any>

const makeForm = async (integrations: unknown, extra: Array<Record<string, unknown>> = []) =>
  (await payload.create({
    collection: 'forms' as never,
    data: { title: 'Contact', fields: [{ blockType: 'text', name: 'name', label: 'Name' }, { blockType: 'email', name: 'email', label: 'Email' }, ...extra], integrations } as never,
    overrideAccess: true,
  })) as unknown as { id: number; integrations: Array<{ id: string }> }

const submit = async (form: number, answers: Record<string, string> = { name: 'Ada Lovelace', email: 'ada@site.test' }, options: Record<string, unknown> = {}) =>
  (
    (await payload.create({
      collection: 'form-submissions' as never,
      data: { form, submissionData: Object.entries(answers).map(([field, value]) => ({ field, value })) } as never,
      overrideAccess: true,
      ...options,
    })) as unknown as { id: number }
  ).id

const logOf = async (submission: number) =>
  (await payload.find({ collection: DELIVERIES as never, where: { submission: { equals: String(submission) } }, sort: 'id', overrideAccess: true, pagination: false })).docs as unknown as Delivery[]

/** Waits until every delivery of the submission has a result. */
async function settled(submission: number): Promise<Delivery[]> {
  for (let i = 0; i < 200; i++) {
    const log = await logOf(submission)
    if (log.length > 0 && log.every((item) => !['waiting', 'sending'].includes(item.status))) return log
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return logOf(submission)
}
const setDelivery = (id: string | number, data: Partial<Delivery>) => payload.update({ collection: DELIVERIES as never, id, data: data as never, overrideAccess: true })
const past = () => new Date(Date.now() - 1000).toISOString()

before(async () => {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      hooks.push({ headers: req.headers, body: JSON.parse(body) as Record<string, unknown> })
      res.end('ok')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
  const config = await buildConfig({
    secret: 'form-integrations-test-secret',
    serverURL: 'https://site.test',
    telemetry: false,
    typescript: { autoGenerate: false },
    logger: { options: { level: 'silent' } } as never,
    admin: { user: 'users' },
    db: adapter,
    collections: [users, customers, forms, submissions, { slug: 'pages', access: { read: () => true }, fields: [{ name: 'title', type: 'text' }] }],
    plugins: [
      websiteBuilder({
        collections: { pages: {} },
        blocks: [{ type: 'heading', label: 'Heading', fields: [{ name: 'text', type: 'text' }] }, ...formBlocks()],
        css: { entry: 'globals.css' },
        theme: false,
        savedSections: false,
        forms: { integrations: { providers: [slackIntegration({ baseUrl: `http://hooks.test:${port}` }), webhookIntegration(), crmIntegration], allowPrivateNetworks: ['localhost'], timeoutMs: 1000, maxAttempts: 3 } },
      }),
    ],
  })
  payload = await getPayload({ config })
  for (const [name, collection, data] of [['admin', 'users', {}], ['viewer', 'users', { viewer: true }], ['customer', 'customers', {}]] as const) {
    const login = { email: `${name}@site.test`, password: 'pass-1234' }
    await payload.create({ collection: collection as never, data: { ...login, ...data } as never, overrideAccess: true })
    tokens[name] = (await payload.login({ collection: collection as never, data: login })).token as string
  }
})
after(() => {
  server.close()
})
beforeEach(() => {
  crm.calls.length = 0
  crm.answer = async () => ({ detail: 'Added.' })
})

/** No jitter. */
const middle = () => 0.5

describe('deliveries', () => {
  it('sends after the save, with the matched fields, and logs it', async () => {
    const form = await makeForm([{ type: 'crm' }, { type: 'webhook', options: { url: `http://localhost:${port}/in` } }, { type: 'crm', enabled: false }])
    const id = await submit(form.id)
    assert.deepEqual((await logOf(id)).map((item) => item.status), ['waiting', 'waiting'])
    assert.equal(crm.calls.length, 0)
    const log = await settled(id)
    assert.deepEqual(log.map((item) => [item.type, item.status, item.attempts]), [['crm', 'sent', 1], ['webhook', 'sent', 1]])
    assert.deepEqual(crm.calls.map(({ mapped, token }) => ({ mapped, token })), [{ mapped: { email: 'ada@site.test', first: 'Ada' }, token: 'crm-token-123456' }])
    assert.deepEqual((hooks.at(-1)!.body.submission as { url: string }).url, `https://site.test/admin/collections/form-submissions/${id}`)
  })

  it('sends nothing for a skipped import, spam, or a box that is not ticked', async () => {
    const form = await makeForm([{ type: 'crm', onlyIf: 'news' }], [{ blockType: 'checkbox', name: 'news', label: 'Newsletter' }])
    assert.equal((await logOf(await submit(form.id, undefined, { context: { [SKIP_FORM_INTEGRATIONS_CONTEXT]: true } }))).length, 0)
    const [off] = await settled(await submit(form.id, { email: 'a@b.co', news: 'false' }))
    assert.deepEqual([off!.status, off!.detail], ['skipped', '"Newsletter" was not ticked.'])
    const [on] = await settled(await submit(form.id, { email: 'a@b.co', news: 'true' }))
    assert.equal(on!.status, 'sent')
    const [empty] = await settled(await submit(form.id, { news: 'true' }))
    assert.deepEqual([empty!.status, empty!.detail], ['skipped', 'The answer has no email.'])
    assert.equal(crm.calls.length, 1)
  })

  it('asks for the tick at every send, and never sends because a text field took its name', async () => {
    const box = { blockType: 'checkbox', name: 'news', label: 'Newsletter' }
    const form = await makeForm([{ id: 'a', type: 'crm' }], [box])
    const id = await submit(form.id, { email: 'a@b.co', news: 'false' })
    const [sent] = await settled(id)
    assert.equal(sent!.status, 'sent')
    // The editor adds the condition later, then someone clicks "Send again".
    await payload.update({ collection: 'forms' as never, id: form.id, data: { integrations: [{ id: 'a', type: 'crm', onlyIf: 'news' }] } as never, overrideAccess: true })
    const again = await answer(rest('POST', `/builder/form-integrations/deliveries/${id}/send-again`, 'admin', { delivery: sent!.id, attempts: sent!.attempts }))
    assert.deepEqual([again.delivery.status, again.delivery.detail], ['skipped', '"Newsletter" was not ticked.'])
    const replaced = await makeForm([{ type: 'crm', onlyIf: 'news' }], [{ ...box, blockType: 'text' }])
    const [refused] = await settled(await submit(replaced.id, { email: 'a@b.co', news: 'no thanks' }))
    assert.equal(refused!.status, 'failed')
    assert.match(refused!.error!, /not a tick box any more/)
    assert.equal(crm.calls.length, 1)
  })

  it('tries again when the settings cannot be read', async () => {
    const read = payload.db.findGlobal
    payload.db.findGlobal = async () => {
      throw new Error('connection lost')
    }
    let id: number
    try {
      id = await submit((await makeForm([{ type: 'crm' }])).id)
      const [first] = await settled(id)
      assert.deepEqual([first!.status, first!.error], ['retrying', 'The form integrations settings could not be read. Try again in a moment.'])
      assert.equal((await rest('GET', '/builder/form-integrations', 'admin')).status, 503)
    } finally {
      payload.db.findGlobal = read
    }
    await setDelivery((await logOf(id))[0]!.id, { nextAt: past() })
    await processFormDeliveries(payload)
    assert.equal((await logOf(id))[0]!.status, 'sent')
  })

  it('tries again on a busy service with the same key, then gives up', async () => {
    crm.answer = async () => {
      throw new FormIntegrationError('CRM answered 503: crm-token-123456 is busy', { status: 503 })
    }
    const id = await submit((await makeForm([{ type: 'crm' }])).id)
    const [first] = await settled(id)
    assert.deepEqual([first!.status, first!.attempts, first!.httpStatus, first!.error], ['retrying', 1, 503, 'CRM answered 503: ••• is busy'])
    const wait = Date.parse(first!.nextAt!) - Date.now()
    assert.ok(wait > 20_000 && wait < 40_000, String(wait))
    // Not due yet.
    await deliver(payload, first!.id)
    assert.equal(crm.calls.length, 1)
    for (const status of ['retrying', 'failed']) {
      await setDelivery(first!.id, { nextAt: past() })
      await processFormDeliveries(payload)
      assert.equal((await logOf(id))[0]!.status, status)
    }
    assert.equal(crm.calls.length, 3)
    assert.equal(new Set(crm.calls.map((call) => call.key)).size, 1)
    await processFormDeliveries(payload)
    assert.equal(crm.calls.length, 3)
  })

  it('does not try a refused request again, and never waits for a stuck service', async () => {
    crm.answer = async () => {
      throw new FormIntegrationError('CRM answered 400: bad', { status: 400 })
    }
    assert.equal((await settled(await submit((await makeForm([{ type: 'crm' }])).id)))[0]!.status, 'failed')
    const started = Date.now()
    crm.answer = () => new Promise(() => {})
    await submit((await makeForm([{ type: 'crm' }])).id)
    assert.ok(Date.now() - started < 1000)
    // Its call belongs to this test, not to the next one.
    while (crm.calls.length < 2) await new Promise((resolve) => setTimeout(resolve, 5))
  })

  it('waits longer each time, and as long as the service asks', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 9].map((tries) => backoffMs(tries, null, middle)), [30_000, 120_000, 600_000, 3_600_000, 21_600_000, 21_600_000])
    assert.equal(backoffMs(1, 90_000, middle), 90_000)
    assert.equal(backoffMs(1, 10 ** 10, middle), 86_400_000)
  })
})

/** Another server: the same database and config, its own memory. */
const otherServer = () => Object.create(payload) as Payload
const waiting = async () => {
  const form = await makeForm([{ type: 'crm' }])
  // Not started by the hook: the delivery is made by hand, as a server left it.
  const id = await submit(form.id, undefined, { context: { [SKIP_FORM_INTEGRATIONS_CONTEXT]: true } })
  const integration = form.integrations[0]!.id
  const delivery = (await payload.create({
    collection: DELIVERIES as never,
    data: { key: `${id}:${integration}`, submission: String(id), form: String(form.id), integration, type: 'crm', label: 'CRM', status: 'waiting', attempts: 0, tries: 0, round: 0, nextAt: past() } as never,
    overrideAccess: true,
  })) as unknown as Delivery
  return { id, delivery }
}

describe('several servers', () => {
  it('only one of many sends it', async () => {
    const { id, delivery } = await waiting()
    crm.answer = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      return {}
    }
    await Promise.all(Array.from({ length: 8 }, () => deliver(otherServer(), delivery.id)))
    assert.deepEqual(crm.calls.map((call) => call.key), [idempotencyKeyOf(delivery)])
    assert.deepEqual([(await logOf(id))[0]!.status, (await logOf(id))[0]!.attempts], ['sent', 1])
  })

  it('picks up what a stopped server left, after its time', async () => {
    const { id, delivery } = await waiting()
    const attempt = { key: `${delivery.id}:1`, delivery: String(delivery.id), startedAt: new Date().toISOString() }
    const claimed = (await payload.create({ collection: ATTEMPTS as never, data: attempt as never, overrideAccess: true })) as unknown as { id: number }
    // The claim is new: its server may still be sending.
    await processFormDeliveries(payload)
    assert.equal(crm.calls.length, 0)
    await payload.update({ collection: ATTEMPTS as never, id: claimed.id, data: { startedAt: new Date(Date.now() - 3_600_000).toISOString() } as never, overrideAccess: true })
    await processFormDeliveries(payload)
    await processFormDeliveries(payload)
    assert.equal(crm.calls.length, 1)
    assert.deepEqual([(await logOf(id))[0]!.status, (await logOf(id))[0]!.attempts], ['sent', 2])
  })

  it('takes the result another server wrote, and never sends it twice', async () => {
    const { id, delivery } = await waiting()
    await payload.create({
      collection: ATTEMPTS as never,
      data: { key: `${delivery.id}:1`, delivery: String(delivery.id), startedAt: past(), finishedAt: past(), outcome: 'sent', detail: 'Added.' } as never,
      overrideAccess: true,
    })
    await processFormDeliveries(payload)
    assert.equal(crm.calls.length, 0)
    assert.equal((await logOf(id))[0]!.status, 'sent')
  })
})

describe('the delivery log', () => {
  it('"Send again" sends once more with the settings of now', async () => {
    const form = await makeForm([{ id: 'a', type: 'slack' }])
    const id = await submit(form.id)
    const [failed] = await settled(id)
    assert.equal(failed!.status, 'failed')
    assert.match(failed!.error!, /Slack is not connected\. Connect it in the form integrations settings/)
    await payload.update({ collection: 'forms' as never, id: form.id, data: { integrations: [{ id: 'a', type: 'crm' }] } as never, overrideAccess: true })
    const path = `/builder/form-integrations/deliveries/${id}/send-again`
    const body = { delivery: failed!.id, attempts: failed!.attempts }
    assert.equal((await answer(rest('POST', path, 'admin', body))).delivery.status, 'sent')
    // The same click again, from a page that still shows the old state.
    assert.equal((await rest('POST', path, 'admin', body)).status, 409)
    assert.equal(crm.calls.length, 1)
  })

  it('a sent one gets a new key, so the receiver does not drop it', async () => {
    const id = await submit((await makeForm([{ type: 'crm' }])).id)
    const [sent] = await settled(id)
    await answer(rest('POST', `/builder/form-integrations/deliveries/${id}/send-again`, 'admin', { delivery: sent!.id, attempts: 1 }))
    assert.equal(new Set(crm.calls.map((call) => call.key)).size, 2)
  })

  it('is for people who may read the submission', async () => {
    const id = await submit((await makeForm([{ type: 'crm' }])).id)
    const [sent] = await settled(id)
    const path = `/builder/form-integrations/deliveries/${id}`
    assert.equal((await rest('GET', path)).status, 401)
    assert.equal((await rest('GET', path, 'customer')).status, 401)
    assert.equal((await rest('POST', `${path}/send-again`, 'customer', { delivery: sent!.id, attempts: 1 })).status, 401)
    assert.equal((await answer(rest('GET', path, 'admin'))).deliveries.length, 1)
    // A delivery of another submission.
    assert.equal((await rest('POST', `/builder/form-integrations/deliveries/${id + 1000}/send-again`, 'admin', { delivery: sent!.id, attempts: 1 })).status, 404)
    for (const slug of [DELIVERIES, ATTEMPTS]) assert.equal((await rest('GET', `/${slug}`, 'admin')).status, 403)
  })

  it('goes with the submission', async () => {
    const id = await submit((await makeForm([{ type: 'crm' }])).id)
    const [sent] = await settled(id)
    await payload.delete({ collection: 'form-submissions' as never, id, overrideAccess: true })
    assert.equal((await logOf(id)).length, 0)
    const left = await payload.find({ collection: ATTEMPTS as never, where: { delivery: { equals: String(sent!.id) } }, overrideAccess: true })
    assert.equal(left.docs.length, 0)
  })
})

describe('keys and access', () => {
  it('stores a key encrypted and never gives it back', async () => {
    const saved = await answer(rest('POST', `/globals/${SETTINGS}`, 'admin', { connections: [{ id: 'main', type: 'slack', name: 'Sales', values: { webhookUrl: SLACK_URL } }] }))
    assert.deepEqual(saved.result.connections, [{ id: 'main', type: 'slack', name: 'Sales', values: {}, status: { webhookUrl: { state: 'set', last4: '4f2a' } } }])
    const raw = (await payload.db.findGlobal({ slug: SETTINGS })) as unknown as { connections: Array<{ values: { webhookUrl: string } }> }
    const stored = raw.connections[0]!.values.webhookUrl
    assert.ok(stored.startsWith('v1:') && !stored.includes('hooks.slack.com'))
    assert.equal(openSecret(stored, payload.secret, CONNECTION_SECRET_LABEL), SLACK_URL)
    // Sealed for this place only.
    assert.equal(openSecret(stored, payload.secret), null)
    for (const path of [`/globals/${SETTINGS}`, '/builder/form-integrations']) {
      const text = await (await rest('GET', path, 'admin')).text()
      assert.ok(!text.includes('abcdefghijklmnop') && !text.includes(stored) && !text.includes('crm-token'), path)
    }
    // A save without the key (a new name) keeps it; a wrong key is refused.
    await rest('POST', `/globals/${SETTINGS}`, 'admin', { connections: [{ ...saved.result.connections[0], name: 'Support' }] })
    const kept = (await payload.db.findGlobal({ slug: SETTINGS })) as unknown as typeof raw & { connections: Array<{ name: string }> }
    assert.deepEqual([kept.connections[0]!.name, kept.connections[0]!.values.webhookUrl], ['Support', stored])
    const bad = await rest('POST', `/globals/${SETTINGS}`, 'admin', { connections: [{ id: 'main', type: 'slack', name: 'Sales', values: { webhookUrl: 'https://evil.test/' } }] })
    assert.equal(bad.status, 400)
    assert.match(await bad.text(), /starts with https:\/\/hooks\.slack\.com/)
  })

  it('only admin users open the settings', async () => {
    assert.equal((await rest('GET', `/globals/${SETTINGS}`)).status, 403)
    assert.equal((await rest('GET', `/globals/${SETTINGS}`, 'customer')).status, 403)
  })

  it('only people who may change forms set up and test integrations', async () => {
    const calls = [['GET', ''], ['POST', '/ask'], ['POST', '/test']] as const
    for (const [method, path] of calls) {
      const body = method === 'POST' ? {} : undefined
      assert.equal((await rest(method, `/builder/form-integrations${path}`, undefined, body)).status, 401)
      assert.equal((await rest(method, `/builder/form-integrations${path}`, 'customer', body)).status, 401)
      assert.equal((await rest(method, `/builder/form-integrations${path}`, 'viewer', body)).status, 403)
    }
  })

  it('visitors never see where a form sends its answers', async () => {
    const form = await makeForm([{ type: 'webhook', options: { url: 'https://hooks.zapier.com/secret-path' } }])
    for (const who of [undefined, 'customer']) assert.ok(!('integrations' in (await answer(rest('GET', `/forms/${form.id}`, who)))))
    assert.equal((await answer(rest('GET', `/forms/${form.id}`, 'admin'))).integrations.length, 1)
  })

  it('a Form block on a page keeps them from visitors too, and writes them to its form', async () => {
    const integrations = [{ id: 'z', type: 'webhook', options: { url: 'https://hooks.zapier.com/secret-path' } }]
    const page = (await payload.create({
      collection: 'pages' as never,
      data: {
        title: 'Contact',
        layout: { version: 1, blocks: [{ id: 'f1', type: 'form', props: { mode: 'build', title: 'Page form', integrations }, slots: { children: [{ id: 'e1', type: 'formEmail', props: { name: 'email', label: 'Email' } }] } }] },
      } as never,
      overrideAccess: true,
    })) as unknown as { id: number }
    const visitor = await (await rest('GET', `/pages/${page.id}`)).text()
    assert.ok(visitor.includes('Page form') && !visitor.includes('secret-path'))
    assert.ok((await (await rest('GET', `/pages/${page.id}`, 'admin')).text()).includes('secret-path'))
    const { docs } = await payload.find({ collection: 'forms' as never, where: { title: { equals: 'Page form' } }, overrideAccess: true })
    assert.deepEqual((docs[0] as unknown as { integrations: unknown }).integrations, integrations)
  })

  it('"Send a test" gives the real result, and refuses private addresses', async () => {
    const fields = [{ name: 'email', label: 'Email', blockType: 'email' }]
    const test = (integration: unknown) => answer(rest('POST', '/builder/form-integrations/test', 'admin', { integration, fields, title: 'Contact', email: 'me@site.test' }))
    assert.deepEqual(await test({ type: 'crm' }), { ok: true, detail: 'Added.' })
    assert.deepEqual(crm.calls[0]!.mapped, { email: 'me@site.test' })
    assert.deepEqual(await test({ type: 'webhook', options: { url: `http://localhost:${port}/in` } }), { ok: true, detail: 'localhost accepted it (200).' })
    assert.equal(hooks.at(-1)!.body.test, true)
    for (const url of ['https://169.254.169.254/latest', 'https://127.0.0.1/', 'https://db.internal/']) assert.match((await test({ type: 'webhook', options: { url } })).error, /private network/)
  })
})

const asAdmin = async () => {
  const { docs } = await payload.find({ collection: 'users' as never, where: { email: { equals: 'admin@site.test' } }, overrideAccess: true })
  return createLocalReq({ user: { ...(docs[0] as object), collection: 'users' } as never }, payload)
}

describe('AI agents', () => {
  const tools = builderMcpTools({ blocks: [], collections: { pages: {} }, forms: true, classes: false })
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tools.find((tool) => tool.name === name)!.handler({ collection: 'forms', ...args }, await asAdmin(), {})
    return { text: result.content[0]!.text, data: result.isError ? null : (JSON.parse(result.content[0]!.text) as Record<string, any>) }
  }

  it('read and set the integrations over MCP, and never see a key', async () => {
    const form = await makeForm([{ id: 'a', type: 'crm', onlyIf: 'news', mapping: { first: false } }], [{ blockType: 'checkbox', name: 'news', label: 'News' }])
    const read = await call('getForm', { id: String(form.id) })
    assert.deepEqual(read.data!.settings.integrations, [{ id: 'a', type: 'crm', onlyIf: 'news', mapping: { first: false } }])
    assert.deepEqual(read.data!.integrationStatus, [{ id: 'a', type: 'crm', ready: true, sends: { email: 'email' } }])
    assert.deepEqual(read.data!.connections.map((item: { type: string; id: string }) => [item.type, item.id]).at(0), ['crm', 'server'])
    assert.ok(!read.text.includes('crm-token') && !read.text.includes('v1:'))
    // What is left out is gone (a JSON value, not a merge), and a pasted key is not stored.
    const saved = await call('updateFormSettings', { id: String(form.id), settings: { integrations: [{ id: 'a', type: 'crm', token: 'pasted-key' }, { type: 'webhook' }] } })
    assert.deepEqual(saved.data!.settings.integrations, [{ id: 'a', type: 'crm' }, { id: 'webhook-2', type: 'webhook' }])
    assert.deepEqual(saved.data!.integrationStatus.map((item: { ready: boolean; problems?: string[] }) => [item.ready, item.problems]), [[true, undefined], [false, ['Fill in "Web address".']]])
    assert.match((await call('updateFormSettings', { id: String(form.id), settings: { integrations: 'slack' } })).text, /must be a list/)
  })

  it('the assistant in the form builder does the same', async () => {
    const form = await makeForm([])
    const req = await asAdmin()
    const formsServer = builderConfigOf(payload)!.collections.forms!
    const workspace = new Workspace({ version: 1, blocks: [{ id: 'e', type: 'formEmail', props: { name: 'email', label: 'Email' } }] }, [])
    const env: ToolEnv = {
      blocks: [], sections: [], bindingSources: null, searchMedia: async () => [], form: true,
      formIntegrations: agentIntegrations(req, { collection: 'forms', id: form.id, server: formsServer, layout: () => workspace.view }),
    }
    assert.deepEqual(toolDefinitions(env).map((tool) => tool.name).slice(-3), ['getFormIntegrations', 'listIntegrationChoices', 'setFormIntegrations'])
    const set = JSON.parse((await runTool('setFormIntegrations', { integrations: [{ type: 'crm' }] }, workspace, env)).content) as { integrationStatus: unknown }
    assert.deepEqual(set.integrationStatus, [{ id: 'crm-1', type: 'crm', ready: true, sends: { email: 'email' } }])
    assert.deepEqual(((await payload.findByID({ collection: 'forms' as never, id: form.id, overrideAccess: true })) as unknown as { integrations: unknown }).integrations, [{ id: 'crm-1', type: 'crm' }])
    assert.equal((await runTool('setFormIntegrations', { integrations: 'x' }, workspace, env)).ok, false)
  })
})

describe('the option', () => {
  const plain = { secret: 'x', db: memory.adapter, telemetry: false, collections: [forms, submissions, { slug: 'pages', fields: [] }] }
  const build = (option: unknown, extra: Partial<typeof plain> = {}) =>
    websiteBuilder({ collections: { pages: {} }, blocks: [], css: { entry: 'globals.css' }, forms: option as never })({ ...plain, ...extra } as never) as { collections: CollectionConfig[]; globals: Array<{ slug: string }> }

  it('`false` leaves the site as it was', () => {
    for (const option of [undefined, { integrations: false }]) {
      const config = build(option)
      assert.ok(!config.collections.some((item) => item.slug === DELIVERIES))
      assert.ok(!config.globals.some((item) => item.slug === SETTINGS))
      assert.ok(!config.collections.find((item) => item.slug === 'forms')!.fields.some((field) => 'name' in field && field.name === 'integrations'))
    }
    assert.ok(build(true).collections.some((item) => item.slug === DELIVERIES))
  })

  it('says what clashes', () => {
    const taken = { ...forms, fields: [...forms.fields, { name: 'integrations', type: 'text' as const }] }
    const collections = [taken, submissions, { slug: 'pages', fields: [] }] as never
    assert.throws(() => build({ integrations: true }, { collections }), /has a field named "integrations" already/)
    // On by default only: an update must not stop a site that has such a field.
    const warned = mock.method(console, 'warn', () => {})
    assert.ok(!build(true, { collections }).collections.some((item) => item.slug === DELIVERIES))
    assert.match(String(warned.mock.calls[0]!.arguments[0]), /Form integrations are off/)
    warned.mock.restore()
    assert.throws(() => build({ integrations: { providers: [crmIntegration, crmIntegration] } }), /two integrations of the type "crm"/)
  })
})
