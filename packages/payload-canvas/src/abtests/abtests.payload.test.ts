// The A/B tests through the real Payload Local API (memory database) and the plugin: the list of
// tests, the public count endpoint and its limits, results and reset.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { buildConfig, getPayload, type CollectionConfig, type Payload, type PayloadRequest } from 'payload'

import { defaultBlocks } from '../blocks'
import type { Block, Layout } from '../core/types'
import { websiteBuilder } from '../plugin'
import { memoryAdapter } from '../plugin/memoryAdapter.test-data'
import { abTestBlocks } from './blocks'
import { AbCollector, parseBeacon } from './collect'
import { AbCounter, storeCounts } from './counter'
import { currentResults, resetNumbers } from './endpoints'
import { FixedWindow } from './limits'
import { AB_COLLECTOR_KEY, AB_CONFIG_KEY } from './shared'
import { needsGoalsScript } from './sync'

const users: CollectionConfig = { slug: 'users', auth: true, fields: [] }
const pages: CollectionConfig = { slug: 'pages', versions: { drafts: true }, admin: { useAsTitle: 'title' }, access: { read: () => true }, fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }] }

const folder = fs.mkdtempSync(path.join(import.meta.dirname, '../../node_modules/.ab-tests-')) // Tailwind resolves from here
fs.writeFileSync(path.join(folder, 'globals.css'), '@import "tailwindcss";')
after(() => fs.rmSync(folder, { recursive: true, force: true }))

const plugin = (abTests?: Parameters<typeof websiteBuilder>[0]['abTests'], key = 'ab-tests') =>
  getPayload({
    key,
    config: buildConfig({
      secret: 'test',
      db: memoryAdapter().adapter,
      collections: [users, pages],
      telemetry: false,
      typescript: { autoGenerate: false },
      plugins: [
        websiteBuilder({
          collections: { pages: { url: (doc) => `/${String(doc.slug)}` } },
          blocks: defaultBlocks({ builtins: [] }).filter((block) => block.type !== 'richText'),
          css: { entry: path.join(folder, 'globals.css') },
          theme: false,
          classes: false,
          comments: false,
          ...(abTests === undefined ? {} : { abTests }),
        }),
      ],
    }),
  } as never)

const version = (id: string, text: string): Block => ({ id, type: 'abVariant', slots: { children: [{ id: `${id}_text`, type: 'text', props: { text } }] } })
const testBlock = (props: Record<string, unknown> = {}, versions = [version('va', 'A'), version('vb', 'B')]): Block => ({
  id: 'b_test',
  type: 'abTest',
  props: { name: 'Headline', goal: 'click', status: 'running', ...props },
  slots: { versions },
})
const layoutOf = (...blocks: Block[]): Layout => ({ version: 1, blocks })

let payload: Payload
let collector: AbCollector
const list = async () => (await payload.find({ collection: 'builder-ab-tests' as never, sort: 'key', pagination: false })).docs as unknown as Array<Record<string, unknown>>
const save = (id: string | number, data: Record<string, unknown>, draft = false) => payload.update({ collection: 'pages' as never, id, data: data as never, draft, overrideAccess: true })

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36'
const beacon = (body: unknown, headers: Record<string, string | null> = {}, user: unknown = null): PayloadRequest => {
  const all: Record<string, string | null> = { 'user-agent': CHROME, 'sec-fetch-site': 'same-origin', ...headers }
  return {
    payload,
    user,
    headers: new Headers(Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null)),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as PayloadRequest
}
const minute = (at = Date.now()) => Math.floor(at / 60_000)
const view = { t: 'b_test', v: 'va', e: 'view' }

let pageId: string | number

before(async () => {
  payload = (await plugin()) as Payload
  collector = payload.config.custom![AB_COLLECTOR_KEY] as AbCollector
  pageId = (await payload.create({ collection: 'pages' as never, data: { title: 'Home', slug: 'home', _status: 'draft', layout: layoutOf(testBlock()) } as never })).id as number
})

describe('the list of tests', () => {
  it('has a draft test, not running before the page is published', async () => {
    const [test] = await list()
    assert.equal(test!.name, 'Headline')
    assert.equal(test!.pageTitle, 'Home')
    assert.equal(test!.status, 'draft')
    assert.equal(await collector.collect(beacon(view)), 'test')
  })
  it('runs once the page is published', async () => {
    await save(pageId, { _status: 'published' })
    const [test] = await list()
    assert.equal(test!.status, 'running')
    assert.ok(test!.startedAt)
    assert.deepEqual(test!.versions, [{ id: 'va', label: 'Version A' }, { id: 'vb', label: 'Version B' }])
  })
  it('gives a copied page a test of its own, not started', async () => {
    const copy = await payload.create({ collection: 'pages' as never, data: { title: 'Copy', slug: 'copy', _status: 'draft', layout: layoutOf(testBlock()) } as never })
    const [block] = (copy as unknown as { layout: Layout }).layout.blocks
    assert.match(String(block!.props!.key), /^b_test-\w+$/)
    assert.equal(block!.props!.status, 'draft')
    assert.deepEqual((await list()).map((test) => [test.pageTitle, test.status]), [['Home', 'running'], ['Copy', 'draft']])
    await payload.delete({ collection: 'pages' as never, id: copy.id })
    assert.equal((await list()).length, 1, 'a test that never ran goes with its page')
  })
  it('keeps the status of a page made again after its first one is gone', async () => {
    const make = () => payload.create({ collection: 'pages' as never, data: { title: 'Again', slug: 'again', _status: 'published', layout: layoutOf({ ...testBlock(), id: 'b_again' }) } as never })
    const first = await make()
    await payload.delete({ collection: 'pages' as never, id: first.id })
    const second = await make()
    const again = (await list()).filter((test) => test.blockId === 'b_again')
    assert.deepEqual(again.map((test) => test.status).toSorted(), ['finished', 'running'], 'the old numbers stay with the old test')
    await payload.delete({ collection: 'pages' as never, id: second.id })
    for (const test of again) await payload.delete({ collection: 'builder-ab-tests' as never, id: test.id as number, overrideAccess: true })
  })
  it('keeps running while only a draft changes', async () => {
    await save(pageId, { _status: 'draft', layout: layoutOf(testBlock({ status: 'finished', name: 'New name' })) }, true)
    const [test] = await list()
    assert.equal(test!.status, 'running')
    assert.equal(test!.name, 'New name')
    await save(pageId, { _status: 'published', layout: layoutOf(testBlock()) })
  })
})

describe('the count endpoint', () => {
  it('counts views and goals of a running test', async () => {
    collector.forget()
    assert.equal(await collector.collect(beacon(view)), null)
    assert.equal(await collector.collect(beacon({ ...view, v: 'vb' })), null)
    assert.equal(await collector.collect(beacon({ ...view, v: 'vb', e: 'goal', s: minute() })), null)
    const found = await currentResults({ payload } as PayloadRequest, collector, 'b_test')
    assert.deepEqual(found!.results.versions.map((v) => [v.visitors, v.conversions]), [[1, 0], [1, 1]])
  })
  const refused: Array<[string, unknown, Record<string, string | null>, unknown, string]> = [
    ['another site', view, { 'sec-fetch-site': 'cross-site' }, null, 'origin'],
    ['a request without a browser', view, { 'sec-fetch-site': null }, null, 'origin'],
    ['a foreign origin', view, { 'sec-fetch-site': null, origin: 'https://evil.test', host: 'site.test' }, null, 'origin'],
    ['a bot', view, { 'user-agent': 'Googlebot/2.1' }, null, 'bot'],
    ['no user agent', view, { 'user-agent': null }, null, 'bot'],
    ['a signed-in editor', view, {}, { id: 1, collection: 'users' }, 'editor'],
    ['a test that does not exist', { ...view, t: 'b_nope' }, {}, null, 'test'],
    ['a version that does not exist', { ...view, v: 'vz' }, {}, null, 'version'],
    ['a goal without the time of the view', { ...view, e: 'goal' }, {}, null, 'body'],
    ['a goal from the future', { ...view, e: 'goal', s: minute() + 600 }, {}, null, 'reset'],
    ['no JSON', 'hello', {}, null, 'body'],
    ['a list', [view], {}, null, 'body'],
    ['a long body', { ...view, x: 'x'.repeat(500) }, {}, null, 'body'],
    ['ids with other characters', { ...view, t: "b'; drop" }, {}, null, 'body'],
  ]
  for (const [name, body, headers, user, reason] of refused) {
    it(`refuses ${name}`, async () => assert.equal(await collector.collect(beacon(body, headers, user)), reason))
  }
  it('counts a signed-in customer and a browser that sends only its origin', async () => {
    assert.equal(await collector.collect(beacon(view, {}, { id: 1, collection: 'customers' })), null)
    assert.equal(await collector.collect(beacon(view, { 'sec-fetch-site': null, origin: 'https://site.test', host: 'site.test' })), null)
  })
  it('limits one address, by the header the site trusts', async () => {
    const limited = new AbCollector({ ...collector.config, trustedIpHeader: 'x-real-ip' }, new AbCounter('unused'))
    const from = (ip: string) => limited.collect(beacon(view, { 'x-real-ip': ip }))
    for (let i = 0; i < 60; i++) assert.equal(await from('1.2.3.4'), null)
    assert.equal(await from('1.2.3.4'), 'limit')
    assert.equal(await from('1.2.3.5'), null)
  })
  it('does not ask the database for every made-up test', async () => {
    let reads = 0
    const counting = { ...payload, config: payload.config, db: { ...payload.db, findOne: async () => (reads++, null) } } as unknown as Payload
    const fresh = new AbCollector(collector.config, new AbCounter('unused'), () => 1_000_000)
    for (let i = 0; i < 500; i++) await fresh.collect({ ...beacon({ ...view, t: `b_${i}` }), payload: counting } as PayloadRequest)
    assert.ok(reads <= 20, `${reads} reads`)
  })
  it('reads the beacon strictly', () => {
    assert.deepEqual(parseBeacon('{"t":"a","v":"b","e":"view"}'), { test: 'a', version: 'b', event: 'view', seen: null })
    for (const text of ['', 'null', '1', '{"t":"a","v":"b","e":"x"}', '{"t":1,"v":"b","e":"view"}', '{"t":"a","v":"b","e":"goal","s":-1}']) assert.equal(parseBeacon(text), null)
  })
})

const row = (test: string, visitors: number) => ({ test, version: 'v', day: '2026-12-24', visitors, conversions: 0 })

describe('storing counts', () => {
  const COUNTS = 'builder-ab-counts'
  const stored = async (test: string) => (await payload.find({ collection: COUNTS as never, where: { test: { equals: test } }, overrideAccess: true })).docs as unknown as Array<{ visitors: number }>

  it('adds to the row of the day', async () => {
    await storeCounts(payload, COUNTS, row('t1', 2))
    await storeCounts(payload, COUNTS, row('t1', 3))
    assert.deepEqual((await stored('t1')).map((r) => r.visitors), [5])
  })
  it('adds when another server made the row first', async () => {
    await storeCounts(payload, COUNTS, row('t2', 1))
    let first = true
    const racing = {
      ...payload,
      db: {
        ...payload.db,
        // The row is not there at the first look, and the unique index refuses the create.
        updateOne: async (args: never) => (first ? ((first = false), null) : payload.db.updateOne(args)),
        create: async () => {
          throw new Error('duplicate key value')
        },
      },
    } as unknown as Payload
    await storeCounts(racing, COUNTS, row('t2', 4))
    assert.deepEqual((await stored('t2')).map((r) => r.visitors), [5])
  })
  it('keeps the counts while the database is down', async () => {
    const counter = new AbCounter(COUNTS, 60_000)
    const errors: unknown[] = []
    const down = { ...payload, logger: { error: (e: unknown) => errors.push(e) }, db: { ...payload.db, updateOne: async () => { throw new Error('down') } } } as unknown as Payload
    const key = { test: 't3', version: 'v', day: '2026-12-24' }
    for (let i = 0; i < 3; i++) counter.add(down, key, 'view')
    await counter.flush(down)
    counter.add(down, key, 'goal')
    await counter.flush(down)
    assert.equal(errors.length, 1, 'says it once')
    await counter.flush(payload)
    const [saved] = (await stored('t3')) as unknown as Array<{ visitors: number; conversions: number }>
    assert.deepEqual([saved!.visitors, saved!.conversions, counter.waiting], [3, 1, 0])
  })
  it('says that counts wait while they are being written', async () => {
    const counter = new AbCounter(COUNTS, 60_000)
    const database = Promise.withResolvers<void>()
    const slow = { ...payload, db: { ...payload.db, updateOne: async (args: never) => (await database.promise, payload.db.updateOne(args)) } } as unknown as Payload
    counter.add(slow, { test: 't4', version: 'v', day: '2026-12-24' }, 'view')
    const written = counter.flush(slow)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(counter.waiting, 1)
    database.resolve()
    await written
    assert.equal(counter.waiting, 0)
  })
  it('opens a new window after the time', () => {
    const window = new FixedWindow(2, 1000, 3)
    assert.deepEqual([window.take('a', 0), window.take('a', 1), window.take('a', 2), window.take('a', 1000)], [true, true, false, true])
    for (let i = 0; i < 100; i++) assert.ok(window.take(`k${i}`, 1001), 'never grows without end')
  })
})

describe('after the test', () => {
  const editor = { id: 1, collection: 'users' }
  it('resets the numbers, and leaves out goals of visitors from before', async () => {
    const before_ = minute() - 5
    assert.equal(await collector.collect(beacon({ ...view, e: 'goal', s: before_ })), null)
    assert.equal((await resetNumbers({ payload, user: null } as never, collector, 'b_test'))?.status, 403)
    assert.equal(await resetNumbers({ payload, user: editor, context: {} } as never, collector, 'b_test'), null)
    assert.equal(await collector.collect(beacon({ ...view, e: 'goal', s: before_ })), 'reset')
    const found = await currentResults({ payload } as PayloadRequest, collector, 'b_test')
    assert.equal(found!.results.visitors, 0)
  })
  it('leaves out counts from before that another server still held', async () => {
    await storeCounts(payload, 'builder-ab-counts', { test: 'b_test', version: 'va', day: '2026-12-24', visitors: 40, conversions: 4 })
    const results = async () => (await currentResults({ payload } as PayloadRequest, collector, 'b_test'))!.results.visitors
    assert.equal(await results(), 0)
    assert.equal(await collector.collect(beacon(view)), null)
    assert.equal(await results(), 1)
    // A test whose key only looks alike, with its own numbers.
    await storeCounts(payload, 'builder-ab-counts', { test: 'old_b_test@x1', version: 'va', day: '2026-12-24', visitors: 7, conversions: 0 })
    // The next reset removes both.
    assert.equal(await resetNumbers({ payload, user: editor, context: {} } as never, collector, 'b_test'), null)
    assert.equal((await payload.count({ collection: 'builder-ab-counts' as never, where: { test: { contains: 'b_test' } }, overrideAccess: true })).totalDocs, 1)
  })
  it('asks for the goals file only while a running test needs it', async () => {
    const config = payload.config.custom![AB_CONFIG_KEY]
    assert.equal(await needsGoalsScript(payload, config), false)
    await save(pageId, { _status: 'published', layout: layoutOf(testBlock({ goal: 'event', goalEvent: 'signup' })) })
    assert.equal(await needsGoalsScript(payload, config), true)
  })
  it('finishes when the test leaves the page, and keeps its numbers', async () => {
    collector.forget()
    assert.equal(await collector.collect(beacon(view)), null)
    // A draft without the test first: the site still runs it.
    await save(pageId, { _status: 'draft', layout: layoutOf() }, true)
    assert.equal((await list())[0]!.status, 'running')
    await save(pageId, { _status: 'published', layout: layoutOf() })
    const [test] = await list()
    assert.equal(test!.status, 'finished')
    assert.ok(test!.endedAt)
    assert.equal(await collector.collect(beacon(view)), 'test')
    assert.equal((await currentResults({ payload } as PayloadRequest, collector, 'b_test'))!.results.visitors, 1)
  })
  it('finishes when the page is unpublished', async () => {
    await save(pageId, { _status: 'published', layout: layoutOf(testBlock()) })
    assert.equal((await list())[0]!.status, 'running')
    await save(pageId, { _status: 'draft' })
    assert.equal((await list())[0]!.status, 'finished')
  })
  it('deletes the numbers with the test', async () => {
    const [test] = await list()
    await payload.delete({ collection: 'builder-ab-tests' as never, id: test!.id as number, overrideAccess: true })
    const { totalDocs } = await payload.count({ collection: 'builder-ab-counts' as never, where: { test: { equals: 'b_test' } }, overrideAccess: true })
    assert.equal(totalDocs, 0)
  })
})

describe('the option', () => {
  it('false leaves out the blocks, the collections and the endpoints', async () => {
    const off = (await plugin(false, 'ab-tests-off')) as Payload
    const builder = off.config.custom!.websiteBuilder as { blocks: Array<{ type: string }> }
    assert.ok(!builder.blocks.some((block) => block.type.startsWith('ab')))
    assert.ok(!Object.keys(off.collections).some((slug) => slug.startsWith('builder-ab')))
    assert.ok(!off.config.endpoints.some((endpoint) => endpoint.path.startsWith('/builder/ab')))
    assert.equal(off.config.custom![AB_CONFIG_KEY], undefined)
  })
  it('refuses a slug that exists', async () => {
    await assert.rejects(() => plugin({ slug: 'pages' }, 'ab-tests-clash'), /named "pages" already exists/)
  })
  it('has blocks that a site can list itself without a clash', () => {
    assert.deepEqual(abTestBlocks().map((block) => block.type), ['abTest', 'abVariant'])
  })
})
