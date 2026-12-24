import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createSessionLeases, LEASE_MS, LEASE_RENEW_MS, OPEN_ELSEWHERE_MESSAGE, type LeaseRow, type LeaseRows } from './lease'

const tick = () => new Promise((resolve) => setImmediate(resolve))
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick()
}

/** Rows with the unique key the database has. Every answer takes a turn, so two servers really interleave. */
function table() {
  let list: LeaseRow[] = []
  let next = 1
  let down = false
  const answer = async () => {
    await tick()
    if (down) throw new Error('down')
  }
  const rows: LeaseRows = {
    async latest(doc) {
      await answer()
      return list.filter((row) => row.doc === doc).toSorted((a, b) => b.generation - a.generation)[0] ?? null
    },
    async create(row) {
      await answer()
      if (list.some((other) => other.doc === row.doc && other.generation === row.generation)) throw new Error('duplicate key value')
      const created = { ...row, id: next++ }
      list.push(created)
      return { ...created }
    },
    async touch(id, at) {
      await answer()
      for (const row of list) if (row.id === id) row.at = at
    },
    async remove(id) {
      await answer()
      list = list.filter((row) => row.id !== id)
    },
    async removeBelow(doc, generation) {
      await answer()
      list = list.filter((row) => row.doc !== doc || row.generation >= generation)
    },
  }
  return { rows, list: () => list, setDown: (value: boolean) => (down = value) }
}

function setup() {
  let now = 0
  let queue: { at: number; fn: () => void; owner: string }[] = []
  const db = table()
  const errors: string[] = []
  const lost: string[] = []
  /** Servers that sleep: their timers do not run. */
  const asleep = new Set<string>()
  const server = (name: string, rowsOf: () => LeaseRows | null = () => db.rows) =>
    createSessionLeases({
      server: name,
      timers: {
        now: () => now,
        set: (fn, ms) => {
          const entry = { at: now + ms, fn, owner: name }
          queue.push(entry)
          return entry
        },
        clear: (handle) => void (queue = queue.filter((entry) => entry !== handle)),
      },
      logger: { error: (message) => void errors.push(message) },
      onLost: (key) => void lost.push(`${name} ${key}`),
      rowsOf,
    })
  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      const due = queue.filter((entry) => entry.at <= end && !asleep.has(entry.owner)).toSorted((a, b) => a.at - b.at)[0]
      if (!due) break
      queue = queue.filter((entry) => entry !== due)
      now = Math.max(now, due.at)
      due.fn()
      await settle()
    }
    now = end
  }
  return { db, errors, lost, asleep, server, advance }
}

describe('session leases', () => {
  it('refuses a second server while the first renews, and lets it in after a release', async () => {
    const t = setup()
    const a = t.server('a')
    const b = t.server('b')
    await a.take('pages:1', null)
    await assert.rejects(b.take('pages:1', null), { message: OPEN_ELSEWHERE_MESSAGE, status: 503 })
    await t.advance(LEASE_MS * 3)
    await assert.rejects(b.take('pages:1', null), { status: 503 })
    await b.take('pages:2', null)
    await a.release('pages:1')
    await b.take('pages:1', null)
    assert.equal(b.size(), 2)
    await b.releaseAll()
    assert.deepEqual([t.db.list().length, t.lost, t.errors], [0, [], []])
  })

  it('gives one document to one of many servers that ask at the same moment', async () => {
    const t = setup()
    for (const doc of ['pages:new', 'pages:expired']) {
      if (doc === 'pages:expired') {
        await t.db.rows.create({ doc, generation: 7, server: 'dead', at: 0 })
        await t.advance(LEASE_MS)
      }
      const servers = Array.from({ length: 6 }, (_, i) => t.server(`${doc}-${i}`))
      const results = await Promise.allSettled(servers.map((server) => server.take(doc, null)))
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1, doc)
      assert.equal(servers.reduce((sum, server) => sum + server.size(), 0), 1, doc)
    }
    assert.deepEqual(t.errors, [])
  })

  it('a server that slept through its lease learns it, and never touches the next owner', async () => {
    const t = setup()
    const a = t.server('a')
    const b = t.server('b')
    await a.take('pages:1', null)
    t.asleep.add('a')
    await t.advance(LEASE_MS)
    await b.take('pages:1', null)
    await settle()
    // Right before a save.
    assert.equal(await a.confirm('pages:1'), false)
    assert.deepEqual(t.lost, ['a pages:1'])
    await a.release('pages:1')
    t.asleep.clear()
    await t.advance(LEASE_MS * 2)
    assert.equal(await b.confirm('pages:1'), true)
    assert.deepEqual(t.db.list().map((row) => row.server), ['b'])
  })

  it('learns it at the renewal too', async () => {
    const t = setup()
    const a = t.server('a')
    await a.take('pages:1', null)
    t.asleep.add('a')
    await t.advance(LEASE_MS)
    await t.server('b').take('pages:1', null)
    t.asleep.clear()
    await t.advance(LEASE_RENEW_MS)
    assert.deepEqual([t.lost, a.size()], [['a pages:1'], 0])
  })

  it('a fresh answer is good enough where the caller says so', async () => {
    const t = setup()
    const a = t.server('a')
    await a.take('pages:1', null)
    t.db.setDown(true)
    assert.equal(await a.confirm('pages:1', LEASE_RENEW_MS), true)
    await assert.rejects(a.confirm('pages:1'), /down/)
  })

  it('opens without the table, and when the database fails (one log line)', async () => {
    const t = setup()
    await t.server('a', () => null).take('pages:1', null)
    assert.equal(t.errors.length, 0)
    t.db.setDown(true)
    const a = t.server('a')
    await a.take('pages:1', null)
    await a.take('pages:2', null)
    assert.equal(await a.confirm('pages:1'), true)
    assert.equal(t.errors.length, 1)
  })
})
