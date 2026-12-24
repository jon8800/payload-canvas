// Each built-in service against a fake `fetch`: the requests it makes, and how it reads answers.

import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { describe, it } from 'node:test'

import type { FormIntegration, FormIntegrationError, FormIntegrationSendArgs, IntegrationSubmission } from '../types'
import { internationalPhone } from './contacts'
import { brevoIntegration, discordIntegration, hubspotIntegration, mailchimpIntegration, slackIntegration, webhookIntegration } from './index'

type Call = { method: string; url: string; headers: Headers; body: Record<string, unknown> & string }
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> }

const submission: IntegrationSubmission = {
  id: '7',
  createdAt: '2026-12-24T00:00:00.000Z',
  form: { id: '3', title: 'Contact' },
  answers: [
    { name: 'name', label: 'Name', type: 'text', value: 'Ada', raw: 'Ada' },
    { name: 'email', label: 'Email', type: 'email', value: 'ada@site.test', raw: 'ada@site.test' },
    { name: 'note', label: 'Note', type: 'textarea', value: 'Hi <!channel> & @everyone [x](https://bad.test)', raw: 'Hi <!channel> & @everyone [x](https://bad.test)' },
    { name: 'ok', label: 'Terms', type: 'consent', value: 'Yes', raw: true },
    { name: 'cv', label: 'CV', type: 'file', value: 'cv.pdf (https://site.test/cv.pdf)', raw: 'cv.pdf (https://site.test/cv.pdf)' },
    { name: 'empty', label: 'Empty', type: 'text', value: '', raw: '' },
  ],
  files: [{ field: 'cv', name: 'cv.pdf', url: 'https://site.test/cv.pdf' }],
  pageUrl: 'https://site.test/contact',
  adminUrl: 'https://site.test/admin/collections/form-submissions/7',
  test: false,
}

/** Sends with the replies in order, and returns the calls. */
async function send(integration: FormIntegration, args: Partial<FormIntegrationSendArgs>, replies: Reply[] = [{}]) {
  const calls: Call[] = []
  const fetch: FormIntegrationSendArgs['fetch'] = async (url, init = {}) => {
    const reply = replies[Math.min(calls.length, replies.length - 1)]!
    const text = typeof init.body === 'string' ? init.body : ''
    calls.push({ method: init.method ?? 'GET', url: String(url), headers: new Headers(init.headers), body: (text ? JSON.parse(text) : '') as Call['body'] })
    const status = reply.status ?? 200
    return new Response(status === 204 ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}), { status, headers: reply.headers })
  }
  const run = integration.send({ submission, credentials: {}, options: {}, mapped: {}, idempotencyKey: 'msg_1', signal: new AbortController().signal, ...args, fetch })
  const outcome = await run.then((result) => ({ result: result ?? {}, error: null }), (error: FormIntegrationError) => ({ result: {} as { detail?: string }, error }))
  return { calls, ...outcome }
}

describe('webhook', () => {
  it('posts the answers as JSON, signed as Standard Webhooks', async () => {
    const secret = `whsec_${Buffer.from('a very secret signing key').toString('base64')}`
    const raw: string[] = []
    const integration = webhookIntegration({ now: () => 1_700_000_000_000 })
    const { calls, result } = await send(
      { ...integration, send: (args) => integration.send({ ...args, fetch: (url, init) => (raw.push(String(init?.body)), args.fetch(url, init)) }) },
      { credentials: { url: 'https://crm.test/in', secret, headers: 'X-Team: sales\nAuthorization: Bearer t' }, options: { url: 'https://ignored.test' } },
    )
    const [call] = calls
    assert.equal(call!.url, 'https://crm.test/in')
    assert.equal(call!.headers.get('x-team'), 'sales')
    assert.equal(call!.headers.get('authorization'), 'Bearer t')
    assert.equal(call!.headers.get('webhook-id'), 'msg_1')
    assert.equal(call!.headers.get('webhook-timestamp'), '1700000000')
    const expected = createHmac('sha256', 'a very secret signing key').update(`msg_1.1700000000.${raw[0]}`).digest('base64')
    assert.equal(call!.headers.get('webhook-signature'), `v1,${expected}`)
    assert.deepEqual(call!.body.answers, { name: 'Ada', email: 'ada@site.test', note: submission.answers[2]!.value, ok: true, cv: submission.answers[4]!.value, empty: '' })
    assert.deepEqual(call!.body.files, submission.files)
    assert.equal(call!.body.event, 'form.submitted')
    assert.match(result.detail!, /crm\.test accepted it/)
  })

  it('without a saved webhook: the pasted address, no signature', async () => {
    const { calls } = await send(webhookIntegration(), { options: { url: ' https://hooks.zapier.com/x ' } })
    assert.equal(calls[0]!.url, 'https://hooks.zapier.com/x')
    assert.equal(calls[0]!.headers.get('webhook-signature'), null)
  })

  it('refuses bad headers when they are saved', () => {
    const headers = webhookIntegration().credentials!.find((item) => item.name === 'headers')!
    assert.equal(headers.validate!('X-A: b\n\nX-C: d'), null)
    for (const bad of ['nonsense', 'X A: b', 'Host: evil.test', 'webhook-id: 1', 'X-A: ünï']) assert.ok(headers.validate!(bad), bad)
  })
})

describe('Slack', () => {
  const credentials = { webhookUrl: 'https://hooks.slack.com/services/T/B/x' }

  it('posts the answers; an answer can notify nobody', async () => {
    const { calls, result } = await send(slackIntegration(), { credentials, options: { message: 'From {{name}}' } }, [{ body: 'ok' }])
    const text = JSON.stringify(calls[0]!.body)
    assert.equal(calls[0]!.url, credentials.webhookUrl)
    assert.equal(calls[0]!.body.text, 'From Ada')
    assert.ok(text.includes('&lt;!channel&gt; &amp; @everyone') && !text.includes('<!channel>'))
    assert.ok(text.includes('<https://site.test/cv.pdf|cv.pdf>'))
    assert.ok((calls[0]!.body.blocks as Array<{ text?: { verbatim: boolean } }>).every((block) => !block.text || block.text.verbatim))
    assert.ok(!text.includes('*Empty*'))
    assert.equal(result.detail, 'Posted in Slack.')
  })

  it('stays inside Slack’s limits with a very long submission', async () => {
    const answers = Array.from({ length: 80 }, (_, i) => ({ name: `a${i}`, label: `Label ${i}`, type: 'textarea', value: 'x'.repeat(5000), raw: 'x' }))
    const { calls } = await send(slackIntegration(), { credentials, submission: { ...submission, answers } }, [{ body: 'ok' }])
    const blocks = calls[0]!.body.blocks as Array<{ text?: { text: string } }>
    assert.ok(blocks.length <= 50)
    assert.ok(blocks.every((block) => (block.text?.text.length ?? 0) <= 3000))
  })

  it('explains a removed webhook and does not try again', async () => {
    const { error } = await send(slackIntegration(), { credentials }, [{ status: 404, body: 'no_service' }])
    assert.match(error!.message, /no longer works.*no_service/)
    assert.equal(error!.retry, false)
    assert.equal((await send(slackIntegration(), { credentials }, [{ status: 500, body: 'rollup_error' }])).error!.retry, true)
  })

  it('takes only Slack addresses', () => {
    const { validate } = slackIntegration().credentials![0]!
    assert.equal(validate!(credentials.webhookUrl), null)
    for (const bad of ['https://evil.test/hooks.slack.com/', 'http://hooks.slack.com/services/x', 'https://hooks.slack.com.evil.test/x']) assert.ok(validate!(bad), bad)
  })
})

describe('Discord', () => {
  const credentials = { webhookUrl: 'https://discord.com/api/webhooks/1/tok' }

  it('waits for the saved message and allows no mentions', async () => {
    const { calls } = await send(discordIntegration(), { credentials })
    assert.equal(calls[0]!.url, `${credentials.webhookUrl}?wait=true`)
    assert.deepEqual(calls[0]!.body.allowed_mentions, { parse: [] })
    const [embed] = calls[0]!.body.embeds as Array<{ fields: Array<{ name: string; value: string }> }>
    assert.deepEqual(embed!.fields.map((field) => field.name), ['Name', 'Email', 'Note', 'Terms', 'CV'])
    assert.ok(embed!.fields[2]!.value.includes('\\[x\\]'))
  })

  it('stays inside Discord’s limits', async () => {
    const answers = Array.from({ length: 40 }, (_, i) => ({ name: `a${i}`, label: 'L'.repeat(300), type: 'text', value: 'x'.repeat(2000), raw: 'x' }))
    const { calls } = await send(discordIntegration(), { credentials, submission: { ...submission, answers } })
    const [embed] = calls[0]!.body.embeds as Array<{ title: string; fields: Array<{ name: string; value: string }> }>
    assert.ok(embed!.fields.length <= 25)
    assert.ok(embed!.fields.every((field) => field.name.length <= 256 && field.value.length <= 1024))
    assert.ok(embed!.fields.reduce((sum, field) => sum + field.name.length + field.value.length, embed!.title.length) <= 6000)
  })

  it('a deleted webhook is not tried again; a busy one is', async () => {
    assert.equal((await send(discordIntegration(), { credentials }, [{ status: 404, body: { message: 'Unknown Webhook' } }])).error!.retry, false)
    const busy = (await send(discordIntegration(), { credentials }, [{ status: 429, body: { message: 'You are being rate limited.', retry_after: 2.5 }, headers: { 'retry-after': '3' } }])).error!
    assert.deepEqual([busy.retry, busy.retryAfterMs], [true, 3000])
  })
})

/** The context of a Mailchimp `load`, with one answer. */
const context = (body: unknown) => ({ credentials: { apiKey: 'abc-us19' }, options: { audience: 'aud' }, signal: new AbortController().signal, fetch: async () => Response.json(body) })

describe('Mailchimp', () => {
  const base = { credentials: { apiKey: 'abc-us19' }, options: { audience: 'aud', tags: ['Web'] }, mapped: { email: 'Ada@Site.test', FNAME: 'Ada' } }


  it('adds the person as pending, then the tags', async () => {
    const { calls, result } = await send(mailchimpIntegration(), base, [{ body: { status: 'pending' } }, { status: 204 }])
    const hash = /members\/([0-9a-f]{32})\?skip_merge_validation=true$/.exec(calls[0]!.url)
    assert.ok(hash && calls[0]!.url.startsWith('https://us19.api.mailchimp.com/3.0/lists/aud/'))
    assert.equal(calls[0]!.method, 'PUT')
    assert.deepEqual(calls[0]!.body, { email_address: 'Ada@Site.test', status_if_new: 'pending', merge_fields: { FNAME: 'Ada' } })
    assert.equal(calls[0]!.headers.get('authorization'), 'Bearer abc-us19')
    assert.ok(calls[1]!.url.endsWith(`${hash[1]}/tags`))
    assert.deepEqual(calls[1]!.body, { tags: [{ name: 'Web', status: 'active' }] })
    assert.match(result.detail!, /asked the person to confirm/)
  })

  it('never subscribes someone who left without asking them', async () => {
    const options = { audience: 'aud', doubleOptIn: false }
    const off = await send(mailchimpIntegration(), { ...base, options }, [{ body: { status: 'unsubscribed' } }])
    assert.equal(off.calls.length, 1)
    assert.equal(off.calls[0]!.body.status_if_new, 'subscribed')
    assert.match(off.result.detail!, /keeps them unsubscribed/)
    const on = await send(mailchimpIntegration(), { ...base, options: { audience: 'aud' } }, [{ body: { status: 'unsubscribed' } }, { body: { status: 'pending' } }])
    assert.deepEqual([on.calls[1]!.method, on.calls[1]!.body], ['PATCH', { status: 'pending' }])
  })

  it('gives Mailchimp’s own error, and refuses what is not an address', async () => {
    const { error } = await send(mailchimpIntegration(), base, [{ status: 400, body: { title: 'Invalid Resource', detail: 'looks fake or invalid' } }])
    assert.deepEqual([error!.message, error!.retry], ['Mailchimp answered 400: looks fake or invalid', false])
    assert.match((await send(mailchimpIntegration(), { ...base, mapped: { email: 'nope' } })).error!.message, /"nope" is not an email address/)
  })

  it('a key cannot name another server', async () => {
    const { calls, error } = await send(mailchimpIntegration(), { ...base, credentials: { apiKey: 'abc-evil.test/x' } })
    assert.equal(calls.length, 0)
    assert.match(error!.message, /not complete/)
  })

  it('lists audiences and the fields that take text', async () => {
    const integration = mailchimpIntegration()
    assert.deepEqual(await integration.options![0]!.load!(context({ lists: [{ id: 'a', name: 'News' }] })), [{ label: 'News', value: 'a' }])
    assert.deepEqual(await integration.loadTargets!(context({ merge_fields: [{ tag: 'A', name: 'Colour', type: 'text' }, { tag: 'B', name: 'Home', type: 'address' }] })), [{ key: 'A', label: 'Colour' }])
  })
})

describe('HubSpot', () => {
  const base = { credentials: { accessToken: 'pat' }, mapped: { email: 'ada@site.test', firstname: 'Ada' } }
  const contacts = 'https://api.hubapi.com/crm/objects/2026-09/contacts'

  it('updates a contact that exists', async () => {
    const { calls, result } = await send(hubspotIntegration(), base)
    assert.deepEqual([calls.length, calls[0]!.method, calls[0]!.url], [1, 'PATCH', `${contacts}/ada%40site.test?idProperty=email`])
    assert.deepEqual(calls[0]!.body, { properties: { firstname: 'Ada' } })
    assert.equal(result.detail, 'Updated the contact.')
  })

  it('creates one that does not, also when another request was faster', async () => {
    const made = await send(hubspotIntegration(), base, [{ status: 404 }, { status: 201 }])
    assert.deepEqual([made.calls[1]!.method, made.calls[1]!.url, made.calls[1]!.body], ['POST', contacts, { properties: { firstname: 'Ada', email: 'ada@site.test' } }])
    const raced = await send(hubspotIntegration(), base, [{ status: 404 }, { status: 409 }, { status: 200 }])
    assert.deepEqual([raced.calls.map((call) => call.method), raced.result.detail], [['PATCH', 'POST', 'PATCH'], 'Updated the contact.'])
  })

  it('says when the key is refused', async () => {
    const { error } = await send(hubspotIntegration(), base, [{ status: 401, body: { status: 'error', message: 'Authentication credentials not found.', category: 'INVALID_AUTHENTICATION' } }])
    assert.deepEqual([error!.message, error!.retry], ['HubSpot refused the key (401): Authentication credentials not found.', false])
  })
})

describe('Brevo', () => {
  const base = { credentials: { apiKey: 'xkeysib' }, options: { lists: ['7', '9'] } }

  it('adds the person to the lists', async () => {
    const { calls, result } = await send(brevoIntegration(), { ...base, mapped: { email: 'ada@site.test', FIRSTNAME: 'Ada', SMS: '+61 (0)412 345 678' } }, [{ status: 201, body: { id: 1 } }])
    assert.equal(calls[0]!.url, 'https://api.brevo.com/v3/contacts')
    assert.equal(calls[0]!.headers.get('api-key'), 'xkeysib')
    assert.deepEqual(calls[0]!.body, { email: 'ada@site.test', attributes: { FIRSTNAME: 'Ada', SMS: '+61412345678' }, listIds: [7, 9], updateEnabled: true })
    assert.equal(result.detail, 'Added to the list.')
  })

  it('leaves out a phone number without a country code instead of losing the contact', async () => {
    const { calls, result } = await send(brevoIntegration(), { ...base, mapped: { email: 'ada@site.test', SMS: '0412 345 678' } }, [{ status: 204 }])
    assert.deepEqual(calls[0]!.body.attributes, {})
    assert.match(result.detail!, /^Updated the contact\. The phone number was left out/)
    assert.equal(internationalPhone('0061 412-345-678'), '0061412345678')
  })
})
