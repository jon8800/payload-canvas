// Counts views and goals. They collect in memory for a few seconds and go to the database as one
// atomic increment per test, version and day, so several servers can count at once. Server-only.

import type { Payload, Where } from 'payload'

export type CountKey = { test: string; version: string; day: string }
export type CountRow = CountKey & { visitors: number; conversions: number }

/** How long counts wait in memory. */
export const AB_FLUSH_MS = 5000
/** With this many rows waiting they are written at once. */
const FLUSH_ROWS = 500
/** Rows kept while the database does not answer. More are dropped: memory stays small. */
const MAX_ROWS = 5000

const rowKey = ({ test, version, day }: CountKey) => `${test}|${version}|${day}`

/** The UTC day of a time, as "2026-12-24". */
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10)

/** Adds one row to the database. The unique index decides when two servers create the same row. */
export async function storeCounts(payload: Payload, collection: string, row: CountRow): Promise<void> {
  const where: Where = { and: [{ test: { equals: row.test } }, { version: { equals: row.version } }, { day: { equals: row.day } }] }
  // `$inc` runs in the database (`SET visitors = visitors + 3`), so no count is lost.
  const increment = () =>
    payload.db.updateOne({
      collection: collection as never,
      where,
      data: { visitors: { $inc: row.visitors }, conversions: { $inc: row.conversions } } as never,
    })
  if (await increment()) return
  try {
    await payload.db.create({ collection: collection as never, data: { ...row } as never })
  } catch (error) {
    // Another server made the row in between. Anything else fails again here.
    if (!(await increment())) throw error
  }
}

export class AbCounter {
  readonly #collection: string
  readonly #flushMs: number
  #rows = new Map<string, CountRow>()
  #timer: ReturnType<typeof setTimeout> | null = null
  #writing: Promise<void> = Promise.resolve()
  #warned = false
  /** Rows a write took from memory and has not stored yet. */
  #inFlight = 0

  constructor(collection: string, flushMs = AB_FLUSH_MS) {
    this.#collection = collection
    this.#flushMs = flushMs
  }

  add(payload: Payload, key: CountKey, event: 'view' | 'goal'): void {
    this.#put({ ...key, visitors: event === 'view' ? 1 : 0, conversions: event === 'goal' ? 1 : 0 })
    if (this.#rows.size >= FLUSH_ROWS) void this.flush(payload)
    else this.#plan(payload)
  }

  /** Rows that are not in the database yet: in memory, or in a write that still runs. */
  get waiting(): number {
    return this.#rows.size + this.#inFlight
  }

  /** Writes what waits. One write runs at a time; a row that fails waits for the next one. Never throws. */
  flush(payload: Payload): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#writing = this.#writing.then(async () => {
      const rows = [...this.#rows.values()]
      this.#rows = new Map()
      this.#inFlight = rows.length
      let failure: unknown = null
      for (const row of rows) {
        if (failure) {
          this.#put(row)
          continue
        }
        try {
          await storeCounts(payload, this.#collection, row)
        } catch (error) {
          failure = error
          this.#put(row)
        }
        this.#inFlight--
      }
      this.#inFlight = 0
      if (!failure) {
        this.#warned = false
        return
      }
      if (!this.#warned) payload.logger.error({ err: failure, msg: '[websiteBuilder] The numbers of the A/B tests could not be saved. They wait in memory and are tried again.' })
      this.#warned = true
      this.#plan(payload)
    })
    return this.#writing
  }

  #put(row: CountRow): void {
    const key = rowKey(row)
    const known = this.#rows.get(key)
    if (known) {
      known.visitors += row.visitors
      known.conversions += row.conversions
    } else if (this.#rows.size < MAX_ROWS) this.#rows.set(key, { ...row })
  }

  #plan(payload: Payload): void {
    if (this.#timer) return
    this.#timer = setTimeout(() => void this.flush(payload), this.#flushMs)
    // A script or a test run may end before that.
    this.#timer.unref?.()
  }
}
