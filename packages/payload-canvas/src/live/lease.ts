// One server at a time per open document.
//
// A live session lives in the memory of one server process. With two servers (a rolling deploy, a
// second instance, `next dev` next to a script), each could open its own session of one document
// and save over the other. So a session takes a lease in Payload's key-value store (`payload.kv`,
// by default a table in the site's database) before it loads the document. Another server refuses
// to open the document while the lease is fresh, and says so. The lease is renewed while the
// session is open, given back when it closes, and ends by itself when a server dies.
//
// A store that fails must not stop anyone from editing: without an answer the session opens.

import { APIError } from 'payload'

/** The part of `payload.kv` the leases use. */
export type LeaseStore = {
  get(key: string): Promise<unknown>
  set(key: string, value: NonNullable<unknown>): Promise<void>
  delete(key: string): Promise<void>
}

export type LeaseTimers = { now(): number; set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }

export type SessionLeases = {
  /** Takes the document's lease. Throws a 503 while another server holds it. */
  take(key: string, store: unknown): Promise<void>
  /** Gives a lease back. */
  release(key: string): Promise<void>
  /** Gives every lease back (the server stops). */
  releaseAll(): Promise<void>
  size(): number
}

const PREFIX = 'payload-canvas:live:'
/** How often an open session renews its lease. */
export const LEASE_RENEW_MS = 10_000
/** How long a lease counts after its last renewal: a server that died frees its documents then. */
export const LEASE_MS = 30_000

export const OPEN_ELSEWHERE_MESSAGE =
  'This page is open on another server. If the site was just deployed, it opens here within 30 seconds.'

type Lease = { server: string; at: number }

const isLease = (value: unknown): value is Lease =>
  typeof value === 'object' && value !== null && typeof (value as Lease).server === 'string' && typeof (value as Lease).at === 'number'

/** The store of a Payload instance, or null (unit tests, a Payload without `kv`). */
function storeOf(payload: unknown): LeaseStore | null {
  const kv = (payload as { kv?: Partial<LeaseStore> } | null)?.kv
  return typeof kv?.get === 'function' && typeof kv.set === 'function' && typeof kv.delete === 'function' ? (kv as LeaseStore) : null
}

export function createSessionLeases(options: { server?: string; timers: LeaseTimers; logger: { error(message: string, error?: unknown): void } }): SessionLeases {
  const { timers, logger } = options
  const server = options.server ?? globalThis.crypto.randomUUID()
  const held = new Map<string, LeaseStore>()
  let timer: unknown = null
  let warned = false

  const failed = (error: unknown) => {
    if (!warned) logger.error('[websiteBuilder] The key-value store did not answer, so two servers could open the same page in the builder.', error)
    warned = true
  }
  const write = (key: string, store: LeaseStore) => store.set(PREFIX + key, { server, at: timers.now() } satisfies Lease)

  const schedule = () => {
    if (timer !== null || held.size === 0) return
    timer = timers.set(() => {
      timer = null
      void Promise.all([...held].map(([key, store]) => write(key, store).catch(failed))).then(schedule)
    }, LEASE_RENEW_MS)
  }

  const release = async (key: string) => {
    const store = held.get(key)
    if (!store) return
    held.delete(key)
    if (held.size === 0 && timer !== null) {
      timers.clear(timer)
      timer = null
    }
    await store.delete(PREFIX + key).catch(failed)
  }

  return {
    async take(key, payload) {
      if (held.has(key)) return
      const store = storeOf(payload)
      if (!store) return
      const current = await store.get(PREFIX + key).catch((error: unknown) => {
        failed(error)
        return null
      })
      if (isLease(current) && current.server !== server && timers.now() - current.at < LEASE_MS) {
        throw new APIError(OPEN_ELSEWHERE_MESSAGE, 503, undefined, true)
      }
      await write(key, store).catch(failed)
      held.set(key, store)
      schedule()
    },
    release,
    async releaseAll() {
      await Promise.all([...held.keys()].map(release))
    },
    size: () => held.size,
  }
}
