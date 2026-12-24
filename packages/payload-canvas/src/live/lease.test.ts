import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createSessionLeases, LEASE_MS, LEASE_RENEW_MS, OPEN_ELSEWHERE_MESSAGE } from './lease'

function setup() {
  let now = 0
  let queue: { at: number; fn: () => void }[] = []
  const timers = {
    now: () => now,
    set: (fn: () => void, ms: number) => {
      const entry = { at: now + ms, fn }
      queue.push(entry)
      return entry
    },
    clear: (handle: unknown) => {
      queue = queue.filter((entry) => entry !== handle)
    },
  }
  const rows = new Map<string, unknown>()
  const kv = {
    get: async (key: string) => rows.get(key) ?? null,
    set: async (key: string, value: unknown) => void rows.set(key, value),
    delete: async (key: string) => void rows.delete(key),
  }
  const errors: string[] = []
  const logger = { error: (message: string) => void errors.push(message) }
  const server = (name: string) => createSessionLeases({ server: name, timers, logger })
  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      const next = queue.filter((entry) => entry.at <= end).toSorted((a, b) => a.at - b.at)[0]
      if (!next) break
      queue = queue.filter((entry) => entry !== next)
      now = next.at
      next.fn()
      await new Promise((resolve) => setImmediate(resolve))
    }
    now = end
  }
  return { rows, kv, errors, server, advance }
}

describe('session leases', () => {
  it('refuses a second server while the first renews, and lets it in after a release', async () => {
    const t = setup()
    const a = t.server('a')
    const b = t.server('b')
    await a.take('pages:1', { kv: t.kv })
    await assert.rejects(b.take('pages:1', { kv: t.kv }), { message: OPEN_ELSEWHERE_MESSAGE, status: 503 })
    await t.advance(LEASE_MS * 3)
    await assert.rejects(b.take('pages:1', { kv: t.kv }), { status: 503 })
    await b.take('pages:2', { kv: t.kv })
    await a.release('pages:1')
    await b.take('pages:1', { kv: t.kv })
    assert.equal(b.size(), 2)
    await b.releaseAll()
    assert.equal(t.rows.size, 0)
  })

  it('takes over from a server that died', async () => {
    const t = setup()
    t.rows.set('payload-canvas:live:pages:1', { server: 'dead', at: 0 })
    await assert.rejects(t.server('b').take('pages:1', { kv: t.kv }), { status: 503 })
    await t.advance(LEASE_MS)
    await t.server('b').take('pages:1', { kv: t.kv })
  })

  it('opens without a store, and when the store fails (one log line)', async () => {
    const t = setup()
    await t.server('a').take('pages:1', {})
    const broken = { get: () => Promise.reject(new Error('down')), set: () => Promise.reject(new Error('down')), delete: () => Promise.reject(new Error('down')) }
    const a = t.server('a')
    await a.take('pages:1', { kv: broken })
    await t.advance(LEASE_RENEW_MS * 2)
    await a.release('pages:1')
    assert.equal(t.errors.length, 1)
  })
})
