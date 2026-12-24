// Two servers with one database: a page is open on one of them, and the other takes it over after
// the first slept through its lease.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { BlockDefinition, Layout } from '../core/types'
import { actorFromUser, type LiveDocStore } from './apply'
import { LEASE_MS, LIVE_LEASES_SLUG, OPEN_ELSEWHERE_MESSAGE } from './lease'
import { createSessionManager, type SessionTarget } from './session'
import { JSON_CODEC } from './storage'
import type { MultiplayerEvent } from './types'

const blocks: BlockDefinition[] = [{ type: 'heading', label: 'Heading', fields: [{ name: 'text', type: 'text' }] }]
const user = { id: 1, name: 'Ana', email: 'ana@x.test' }
const target: SessionTarget = { collection: 'pages', id: 'p1', field: 'layout', drafts: true, autosave: true }
const layoutOf = (text: string): Layout => ({ version: 1, blocks: [{ id: 'h1', type: 'heading', props: { text } }] })
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

type Row = Record<string, unknown> & { id: number }

/** One document and the leases, as a Payload instance gives them. */
function database() {
  let doc: Record<string, unknown> = { id: 'p1', layout: layoutOf('Start') }
  let rows: Row[] = []
  let next = 1
  const store = {
    collections: { [LIVE_LEASES_SLUG]: {} },
    db: {
      find: async ({ where }: { where: { doc: { equals: string } } }) => ({ docs: rows.filter((row) => row.doc === where.doc.equals).toSorted((a, b) => Number(b.generation) - Number(a.generation)).slice(0, 1) }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (rows.some((row) => row.key === data.key)) throw new Error('duplicate key value')
        const row = { ...data, id: next++ }
        rows.push(row)
        return row
      },
      updateOne: async ({ where, data }: { where: { id: { equals: number } }; data: Record<string, unknown> }) => {
        for (const row of rows) if (row.id === where.id.equals) Object.assign(row, data)
      },
      deleteMany: async ({ where }: { where: { id?: { equals: number }; and?: [{ doc: { equals: string } }, { generation: { less_than: number } }] } }) => {
        rows = rows.filter((row) => (where.id ? row.id !== where.id.equals : row.doc !== where.and![0].doc.equals || Number(row.generation) >= where.and![1].generation.less_than))
      },
    },
    findByID: async () => structuredClone(doc),
    update: async ({ data }: { data: Record<string, unknown> }) => (doc = { ...doc, ...structuredClone(data) }),
  }
  return { store: store as unknown as LiveDocStore, text: () => (doc.layout as Layout).blocks[0]!.props!.text, leases: () => rows.length }
}

/** A server with a clock of its own: a server whose clock does not move sleeps. */
function server(db: ReturnType<typeof database>, clock: { now: number }) {
  let queue: { at: number; fn: () => void }[] = []
  const errors: string[] = []
  const sessions = createSessionManager({
    timers: {
      now: () => clock.now,
      set: (fn, ms) => {
        const entry = { at: clock.now + ms, fn }
        queue.push(entry)
        return entry
      },
      clear: (handle) => void (queue = queue.filter((entry) => entry !== handle)),
    },
    logger: { error: (message) => void errors.push(message) },
  })
  return {
    sessions,
    errors,
    async wake() {
      const due = queue.filter((entry) => entry.at <= clock.now)
      queue = queue.filter((entry) => !due.includes(entry))
      for (const entry of due) entry.fn()
      await settle()
    },
    async open(clientId: string) {
      const events: MultiplayerEvent[] = []
      let closed = false
      await sessions.connect({ target, store: db.store, clientId, user, send: (event) => void events.push(event), close: () => void (closed = true) })
      return { events, closed: () => closed }
    },
    edit: (text: string) => sessions.commit({ target, store: db.store, user, actor: actorFromUser(user), blocks, ops: [{ type: 'update', id: 'h1', props: { text } }] }),
  }
}

describe('two servers, one page', () => {
  for (const how of ['its autosave', 'Publish', 'a new edit', 'Restore'] as const) {
    it(`a server that slept never saves over the next one (${how})`, async () => {
      const clock = { now: 0 }
      const db = database()
      const a = server(db, clock)
      const b = server(db, clock)
      const editor = await a.open('tab-a')
      assert.equal((await a.edit('From A')).ok, true)
      await assert.rejects(b.open('tab-b'), { message: OPEN_ELSEWHERE_MESSAGE })

      clock.now += LEASE_MS
      await b.open('tab-b')
      assert.equal((await b.edit('From B')).ok, true)
      assert.deepEqual(await b.sessions.flush('pages', 'p1'), { ok: true })

      if (how === 'its autosave') await a.wake()
      if (how === 'Publish') assert.deepEqual(await a.sessions.flush('pages', 'p1'), { ok: false, error: OPEN_ELSEWHERE_MESSAGE })
      if (how === 'a new edit') assert.deepEqual([(await a.edit('Again from A')).ok], [false])
      if (how === 'Restore') await assert.rejects(a.sessions.resetFor('pages', 'p1', layoutOf('Old'), layoutOf('Old'), async () => assert.fail('never runs')), { status: 503 })

      assert.equal(db.text(), 'From B')
      assert.equal(editor.closed(), true)
      assert.equal(editor.events.at(-1)!.type, 'error')
      assert.deepEqual([a.sessions.size(), a.sessions.unsaved(), db.leases()], [0, 0, 1])
      assert.match(a.errors.join(), /The edits it had not saved are lost/)
      assert.equal((await b.edit('B goes on')).ok, true)
    })
  }

  it('a page that cannot be read stays free for the other server', async () => {
    const db = database()
    const codec = { ...JSON_CODEC, decode: () => { throw new Error('unknown block') } }
    const clock = { now: 0 }
    await assert.rejects(server(db, clock).sessions.connect({ target: { ...target, codec }, store: db.store, clientId: 'a', user, send: () => {} }), /unknown block/)
    assert.equal(db.leases(), 0)
    await server(db, clock).open('tab-b')
  })

  it('a server that stops saves, closes its editors and takes no more edits', async () => {
    const clock = { now: 0 }
    const db = database()
    const a = server(db, clock)
    const editor = await a.open('tab-a')
    await a.edit('Last words')
    await a.sessions.stop()
    assert.deepEqual([db.text(), editor.closed(), db.leases(), (await a.edit('Too late')).ok], ['Last words', true, 0, false])
    const b = server(db, clock)
    await b.open('tab-a')
    assert.equal((await b.edit('Next server')).ok, true)
  })

  it('gives the page to one of two servers that open it at the same moment', async () => {
    const db = database()
    const clock = { now: 0 }
    const results = await Promise.allSettled([server(db, clock).open('a'), server(db, clock).open('b')])
    assert.deepEqual(results.map((result) => result.status).toSorted(), ['fulfilled', 'rejected'])
  })
})
