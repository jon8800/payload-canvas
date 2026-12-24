// Limits for the public count endpoint, in this server's memory. Nothing here is stored or logged.

import { createHash, randomBytes } from 'node:crypto'

type Window = { from: number; count: number }

/** At most `max` events per key in each window of `windowMs`. Keeps at most `maxKeys` keys. */
export class FixedWindow {
  readonly #max: number
  readonly #windowMs: number
  readonly #maxKeys: number
  #windows = new Map<string, Window>()

  constructor(max: number, windowMs: number, maxKeys = 20_000) {
    this.#max = max
    this.#windowMs = windowMs
    this.#maxKeys = maxKeys
  }

  take(key: string, now: number): boolean {
    const known = this.#windows.get(key)
    if (known && now - known.from < this.#windowMs) {
      if (known.count >= this.#max) return false
      known.count += 1
      return true
    }
    if (!known && this.#windows.size >= this.#maxKeys) {
      for (const [old, window] of this.#windows) if (now - window.from >= this.#windowMs) this.#windows.delete(old)
      // Full of fresh keys: someone sends made-up ones. Start again rather than grow.
      if (this.#windows.size >= this.#maxKeys) this.#windows.clear()
    }
    this.#windows.set(key, { from: now, count: 1 })
    return true
  }
}

/** New on every start, so the hash of an address means nothing outside this process. */
const salt = randomBytes(16)

export const hashAddress = (ip: string): string => createHash('sha256').update(salt).update(ip).digest('base64url').slice(0, 16)
