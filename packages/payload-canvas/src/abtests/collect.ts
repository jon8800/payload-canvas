// `POST {api}/builder/ab`: counts one view or one goal. Public. The browser sends the test, the
// version and what happened, nothing about the visitor. The answer is always 204: a stranger learns
// nothing, and a browser does not read it.

import type { Payload, PayloadRequest } from 'payload'

import { clientIp } from '../forms/spam'
import { isAdminUser } from '../plugin/access'
import type { AbTestsServerConfig } from './config'
import { AbCounter, dayOf } from './counter'
import { FixedWindow, hashAddress } from './limits'
import { AB_BOTS } from './scripts'
import { countsKey, findAbTest, type StoredAbTest } from './store'

/** What the browser sends. `s`: the minute the visitor saw the test, with a goal. */
export type AbBeacon = { test: string; version: string; event: 'view' | 'goal'; seen: number | null }

const MAX_BODY = 400
const ID = /^[\w-]{1,80}$/

/** How long a server remembers that a test runs (or does not). */
const KNOWN_MS = 15_000
const MAX_KNOWN = 1000

export function parseBeacon(text: string): AbBeacon | null {
  if (text.length > MAX_BODY) return null
  try {
    const { t, v, e, s } = JSON.parse(text) as Record<string, unknown>
    if (typeof t !== 'string' || typeof v !== 'string' || !ID.test(t) || !ID.test(v) || (e !== 'view' && e !== 'goal')) return null
    if (e === 'goal' && (typeof s !== 'number' || !Number.isSafeInteger(s) || s <= 0)) return null
    return { test: t, version: v, event: e, seen: typeof s === 'number' ? s : null }
  } catch {
    return null
  }
}

/** Why a request does not count. For tests; the visitor always gets 204. */
export type AbRefusal = 'origin' | 'bot' | 'editor' | 'body' | 'limit' | 'test' | 'version' | 'reset'

export class AbCollector {
  readonly config: AbTestsServerConfig
  readonly counter: AbCounter
  readonly #now: () => number
  #known = new Map<string, { test: StoredAbTest | null; at: number }>()
  /** One address: enough for an office behind one connection, not for a script. */
  readonly #perAddress = new FixedWindow(60, 10 * 60_000)
  readonly #perTest = new FixedWindow(6000, 60_000, 2000)
  /** Database reads for tests this server does not know: made-up ids cannot flood the database. */
  readonly #lookups = new FixedWindow(20, 1000, 1)

  constructor(config: AbTestsServerConfig, counter: AbCounter, now: () => number = Date.now) {
    this.config = config
    this.counter = counter
    this.#now = now
  }

  /** Reads the test again from the database at the next beacon (it was saved or reset). */
  forget(key?: string): void {
    if (key === undefined) this.#known.clear()
    else this.#known.delete(key)
  }

  async #test(payload: Payload, key: string): Promise<StoredAbTest | null> {
    const now = this.#now()
    const known = this.#known.get(key)
    if (known && now - known.at < KNOWN_MS) return known.test
    if (!this.#lookups.take('db', now)) return known?.test ?? null
    const test = await findAbTest(payload, this.config, key)
    if (this.#known.size >= MAX_KNOWN) this.#known.clear()
    this.#known.set(key, { test, at: now })
    return test
  }

  /** Counts the request, or says why not. */
  async collect(req: PayloadRequest): Promise<AbRefusal | null> {
    if (!sameSite(req)) return 'origin'
    const agent = req.headers.get('user-agent') ?? ''
    if (!agent || AB_BOTS.test(agent)) return 'bot'
    // People who work on the site do not count, also on the published page.
    if (isAdminUser({ req })) return 'editor'
    const beacon = parseBeacon((await req.text?.().catch(() => '')) ?? '')
    if (!beacon) return 'body'
    const now = this.#now()
    const ip = clientIp(req.headers, this.config.trustedIpHeader)
    if (ip && !this.#perAddress.take(hashAddress(ip), now)) return 'limit'
    const test = await this.#test(req.payload, beacon.test)
    if (test?.status !== 'running') return 'test'
    if (!test.versions.some((version) => version.id === beacon.version)) return 'version'
    if (!this.#perTest.take(test.key, now)) return 'limit'
    if (beacon.event === 'goal') {
      const seen = beacon.seen! * 60_000
      // Seen before the numbers were reset (or in the future): this visitor is not in them.
      if ((test.resetAt && beacon.seen! < Math.floor(Date.parse(test.resetAt) / 60_000)) || seen > now + 5 * 60_000) return 'reset'
    }
    this.counter.add(req.payload, { test: countsKey(test), version: beacon.version, day: dayOf(now) }, beacon.event)
    return null
  }
}

/** The site itself, or an origin the Payload config lists (`cors`), for a site on another host. */
function sameSite(req: PayloadRequest): boolean {
  const site = req.headers.get('sec-fetch-site')
  if (site === 'same-origin' || site === 'same-site') return true
  const origin = req.headers.get('origin')
  // A browser sends one of the two with every POST.
  if (!origin) return false
  try {
    if (!site && new URL(origin).host === req.headers.get('host')) return true
  } catch {
    return false
  }
  const { cors } = req.payload.config
  const allowed = Array.isArray(cors) ? cors : cors && typeof cors === 'object' ? cors.origins : cors
  return allowed === '*' || (Array.isArray(allowed) && allowed.includes(origin))
}

const COUNTERS = Symbol.for('payload-canvas/ab-counters')

/** One counter per process and collection: a hot reload or a second bundle does not lose what waits. */
export function defaultCounter(collection: string): AbCounter {
  const store = globalThis as unknown as Record<symbol, Map<string, AbCounter> | undefined>
  const counters = (store[COUNTERS] ??= new Map())
  let counter = counters.get(collection)
  if (!counter) counters.set(collection, (counter = new AbCounter(collection)))
  return counter
}
