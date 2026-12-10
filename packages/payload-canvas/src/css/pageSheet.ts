// The page CSS as a file: `GET {api}/builder/page-css/<hash>.css`. Server-only.
//
// A page that puts its generated CSS in a `<style>` tag sends that CSS twice: once in the HTML and
// again in the React Server Components payload that Next.js puts in the same HTML for hydration.
// A `<link>` sends only the address, and the browser keeps the file for every later visit.
//
// The sheets live in Payload's key-value store (`payload.kv`, the `payload-kv` collection by
// default), keyed by a hash of the CSS, so the file still exists after a restart while a cached
// page points at it. A sheet that no page rendered and no browser asked for in 30 days is deleted.

import { createHash } from 'node:crypto'
import type { Endpoint, Payload } from 'payload'

/** Path below the API route of the page stylesheets: `GET {api}/builder/page-css/<hash>.css`. */
export const PAGE_CSS_PATH = '/builder/page-css'

/** Prefix of the keys in Payload's key-value store. */
export const PAGE_CSS_KEY_PREFIX = 'payload-canvas:page-css:'

const DAY_MS = 24 * 60 * 60 * 1000

/** A stored sheet that no page rendered and no browser asked for in this long is deleted. */
export const PAGE_CSS_KEEP_MS = 30 * DAY_MS

/** A process writes a sheet's time again (to keep it) and looks for old sheets at most this often. */
const TOUCH_MS = DAY_MS

const HASH_LENGTH = 20
const FILE_PATTERN = new RegExp(`^([a-f0-9]{${HASH_LENGTH}})\\.css$`)

type StoredPageCss = { css: string; at: number }

type Store = Payload['kv']

/** Per store: when this process last wrote each hash, the writes in progress, the last prune. */
type StoreState = { touched: Map<string, number>; writing: Map<string, Promise<void>>; prunedAt: number }
const states = new WeakMap<Store, StoreState>()

function stateOf(store: Store): StoreState {
  let state = states.get(store)
  if (!state) {
    state = { touched: new Map(), writing: new Map(), prunedAt: 0 }
    states.set(store, state)
  }
  return state
}

/** The hash in the file name. The same CSS always gets the same hash. */
export function pageCssHash(css: string): string {
  return createHash('sha256').update(css).digest('hex').slice(0, HASH_LENGTH)
}

/** The address of a stored sheet, below the API route. */
export function pageCssPath(payload: Payload, hash: string): string {
  return `${payload.config.routes?.api ?? '/api'}${PAGE_CSS_PATH}/${hash}.css`
}

/**
 * Stores the CSS (once per process and day for the same CSS) and returns its hash. Throws when the
 * store fails, so the caller can fall back to a `<style>` tag.
 */
export async function storePageCss(payload: Payload, css: string, now = Date.now()): Promise<string> {
  const hash = pageCssHash(css)
  const state = stateOf(payload.kv)
  const last = state.touched.get(hash)
  if (last !== undefined && now - last < TOUCH_MS) return hash
  let write = state.writing.get(hash)
  if (!write) {
    write = payload.kv.set(`${PAGE_CSS_KEY_PREFIX}${hash}`, { css, at: now } satisfies StoredPageCss).finally(() => state.writing.delete(hash))
    state.writing.set(hash, write)
  }
  await write
  state.touched.set(hash, now)
  prunePageCss(payload, now).catch((error) => payload.logger.warn({ err: error, msg: '[builder] Could not delete old page stylesheets.' }))
  return hash
}

/**
 * Deletes the stored sheets older than `PAGE_CSS_KEEP_MS`, at most once a day per process. Sheets
 * this process wrote are kept: its cached pages may still point at them.
 */
export async function prunePageCss(payload: Payload, now = Date.now()): Promise<number> {
  const state = stateOf(payload.kv)
  if (now - state.prunedAt < TOUCH_MS) return 0
  state.prunedAt = now
  const keys = (await payload.kv.keys()).filter((key) => key.startsWith(PAGE_CSS_KEY_PREFIX))
  let deleted = 0
  for (const key of keys) {
    if (state.touched.has(key.slice(PAGE_CSS_KEY_PREFIX.length))) continue
    const stored = await payload.kv.get<StoredPageCss>(key)
    if (stored && typeof stored.at === 'number' && now - stored.at < PAGE_CSS_KEEP_MS) continue
    await payload.kv.delete(key)
    deleted++
  }
  return deleted
}

const cssResponse = (body: string, status: number, cacheControl: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' } })

/**
 * `GET {api}/builder/page-css/<hash>.css`: a stored page sheet. The file never changes (new CSS
 * gets a new hash), so browsers keep it for a year. Public: it holds only CSS. A request writes the
 * sheet's time again at most once a day, so a sheet in use is never deleted.
 */
export function pageCssEndpoint(): Endpoint {
  return {
    path: `${PAGE_CSS_PATH}/:file`,
    method: 'get',
    handler: async (req) => {
      const file = String((req.routeParams as Record<string, unknown> | undefined)?.file ?? '')
      const hash = FILE_PATTERN.exec(file)?.[1]
      if (!hash) return cssResponse('/* Not found */', 404, 'no-store')
      const key = `${PAGE_CSS_KEY_PREFIX}${hash}`
      const stored = await req.payload.kv.get<StoredPageCss>(key).catch(() => null)
      if (!stored || typeof stored.css !== 'string') return cssResponse('/* Not found */', 404, 'no-store')
      const now = Date.now()
      if (typeof stored.at !== 'number' || now - stored.at >= TOUCH_MS) {
        await req.payload.kv.set(key, { css: stored.css, at: now } satisfies StoredPageCss).catch(() => undefined)
      }
      return cssResponse(stored.css, 200, 'public, max-age=31536000, immutable')
    },
  }
}
