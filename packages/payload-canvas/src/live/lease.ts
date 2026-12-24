// One server at a time per open document.
//
// A live session lives in the memory of one server process. With two servers (a rolling deploy, a
// second instance, `next dev` next to a script), each could open its own session of one document
// and save over the other. So a session holds a lease: a row in the hidden collection
// `builder-live-leases`.
//
// - Taking: every takeover has a number, one higher than the last, and the row's key
//   (`<document>#<number>`) is unique. Two servers that take the same document at the same moment
//   both write number 8, and the database lets one of them. The other one is refused.
// - Holding: the server with the highest number owns the document. It renews only its own row, by
//   its id, so a server that slept through its lease never touches the row of the next owner.
// - Saving: the session asks right before each save whether it still owns the document
//   (`confirm`). A server that lost it saves nothing and closes its editors.
//
// A database without the table (a migration that did not run) must not stop anyone from editing:
// then the session opens without a lease, and the log says so.

import { APIError, type CollectionConfig, type Payload } from 'payload'

export const LIVE_LEASES_SLUG = 'builder-live-leases'

export type LeaseRow = { id: string | number; doc: string; generation: number; server: string; at: number }

/** The rows of the leases. Tests pass their own. */
export type LeaseRows = {
  /** The row with the highest number, or null. */
  latest(doc: string): Promise<LeaseRow | null>
  /** Must fail when the document has a row with this number. */
  create(row: Omit<LeaseRow, 'id'>): Promise<LeaseRow>
  /** Renews one row. Nothing happens when it is gone. */
  touch(id: LeaseRow['id'], at: number): Promise<unknown>
  remove(id: LeaseRow['id']): Promise<unknown>
  /** Removes the rows of earlier owners. */
  removeBelow(doc: string, generation: number): Promise<unknown>
}

export type LeaseTimers = { now(): number; set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }

export type SessionLeases = {
  /** Takes the document's lease. Throws a 503 while another server holds it. */
  take(key: string, payload: unknown): Promise<void>
  /**
   * True while this server owns the document (also when it opened without a lease). `freshMs`: an
   * answer of the database that is not older is good enough. False: `onLost` ran.
   */
  confirm(key: string, freshMs?: number): Promise<boolean>
  /** Gives a lease back. */
  release(key: string): Promise<void>
  /** Gives every lease back (the server stops). */
  releaseAll(): Promise<void>
  size(): number
}

/** How often an open session renews its lease. */
export const LEASE_RENEW_MS = 10_000
/** How long a lease counts after its last renewal: a server that died frees its documents then. */
export const LEASE_MS = 30_000

export const OPEN_ELSEWHERE_MESSAGE =
  'This page is open on another server. If the site was just deployed, it opens here within 30 seconds.'

export const openElsewhere = () => new APIError(OPEN_ELSEWHERE_MESSAGE, 503, undefined, true)

const never = () => false

/** Only the plugin reads and writes it, past the access rules. */
export function leasesCollection(): CollectionConfig {
  return {
    slug: LIVE_LEASES_SLUG,
    labels: { singular: 'Open page', plural: 'Open pages' },
    access: { read: never, create: never, update: never, delete: never },
    admin: { hidden: true },
    graphQL: false,
    lockDocuments: false,
    disableDuplicate: true,
    timestamps: false,
    fields: [
      { name: 'key', type: 'text', required: true, unique: true, index: true },
      { name: 'doc', type: 'text', required: true, index: true },
      { name: 'generation', type: 'number', required: true },
      { name: 'server', type: 'text', required: true },
      { name: 'at', type: 'number', required: true },
    ],
  }
}

const rowOf = (doc: Record<string, unknown>): LeaseRow => ({
  id: doc.id as string | number,
  doc: String(doc.doc),
  generation: Number(doc.generation),
  server: String(doc.server),
  at: Number(doc.at),
})

/** The rows in the database of a Payload instance, or null (unit tests, a config without the plugin's collection). */
export function databaseLeaseRows(payload: unknown): LeaseRows | null {
  const { db, collections } = (payload ?? {}) as Partial<Pick<Payload, 'db' | 'collections'>>
  if (!db || !collections || !(LIVE_LEASES_SLUG in collections)) return null
  const collection = LIVE_LEASES_SLUG as never
  return {
    async latest(doc) {
      const { docs } = await db.find<Record<string, unknown> & { id: string }>({ collection, where: { doc: { equals: doc } }, sort: '-generation', limit: 1, pagination: false } as never)
      return docs[0] ? rowOf(docs[0]) : null
    },
    create: async (row) => rowOf((await db.create({ collection, data: { ...row, key: `${row.doc}#${row.generation}` } as never })) as Record<string, unknown>),
    // By a query, not by `id`: some adapters write the row again when an update by id finds none.
    touch: (id, at) => db.updateOne({ collection, where: { id: { equals: id } }, data: { at } as never } as never),
    remove: (id) => db.deleteMany({ collection, where: { id: { equals: id } } }),
    removeBelow: (doc, generation) => db.deleteMany({ collection, where: { and: [{ doc: { equals: doc } }, { generation: { less_than: generation } }] } }),
  }
}

type Held = { rows: LeaseRows; id: LeaseRow['id']; /** When the database last said that the lease is ours. */ confirmed: number }

export function createSessionLeases(options: {
  server?: string
  timers: LeaseTimers
  logger: { error(message: string, error?: unknown): void }
  /** Another server owns the document now: its session here must end. */
  onLost?: (key: string) => void
  rowsOf?: (payload: unknown) => LeaseRows | null
}): SessionLeases {
  const { timers, logger, onLost, rowsOf = databaseLeaseRows } = options
  const server = options.server ?? globalThis.crypto.randomUUID()
  const held = new Map<string, Held>()
  let timer: unknown = null
  let warned = false

  const failed = (error: unknown) => {
    if (!warned) logger.error(`[websiteBuilder] The leases ("${LIVE_LEASES_SLUG}") could not be read or written, so two servers could open the same page in the builder. Run your migrations.`, error)
    warned = true
  }

  /** Asks the database who owns the document. Throws when it does not answer. */
  const check = async (key: string, lease: Held): Promise<boolean> => {
    const asked = timers.now()
    const latest = await lease.rows.latest(key)
    // Released, or taken again, while the answer was on its way.
    if (held.get(key) !== lease) return held.has(key)
    if (latest?.id === lease.id) {
      lease.confirmed = asked
      return true
    }
    held.delete(key)
    onLost?.(key)
    return false
  }

  const renew = async (key: string, lease: Held) => {
    try {
      await lease.rows.touch(lease.id, timers.now())
      await check(key, lease)
    } catch (error) {
      failed(error)
    }
  }

  const schedule = () => {
    if (timer !== null || held.size === 0) return
    timer = timers.set(() => {
      timer = null
      void Promise.all([...held].map(([key, lease]) => renew(key, lease))).then(schedule)
    }, LEASE_RENEW_MS)
  }

  const release = async (key: string) => {
    const lease = held.get(key)
    if (!lease) return
    held.delete(key)
    if (held.size === 0 && timer !== null) {
      timers.clear(timer)
      timer = null
    }
    await lease.rows.remove(lease.id).catch(failed)
  }

  return {
    async take(key, payload) {
      if (held.has(key)) return
      const rows = rowsOf(payload)
      if (!rows) return
      const blocks = (row: LeaseRow | null) => row !== null && row.server !== server && timers.now() - row.at < LEASE_MS
      let generation: number
      try {
        const current = await rows.latest(key)
        if (blocks(current)) throw openElsewhere()
        generation = (current?.generation ?? 0) + 1
      } catch (error) {
        if (error instanceof APIError) throw error
        failed(error)
        return
      }
      const asked = timers.now()
      let own: LeaseRow
      try {
        own = await rows.create({ doc: key, generation, server, at: asked })
      } catch (error) {
        // Another server was a moment faster. Anything else is the database.
        if (blocks(await rows.latest(key).catch(() => null))) throw openElsewhere()
        failed(error)
        return
      }
      held.set(key, { rows, id: own.id, confirmed: asked })
      schedule()
      void rows.removeBelow(key, generation).catch(failed)
    },

    async confirm(key, freshMs = 0) {
      const lease = held.get(key)
      if (!lease) return true
      if (freshMs > 0 && timers.now() - lease.confirmed < freshMs) return true
      return check(key, lease)
    },

    release,
    async releaseAll() {
      await Promise.all([...held.keys()].map(release))
    },
    size: () => held.size,
  }
}
