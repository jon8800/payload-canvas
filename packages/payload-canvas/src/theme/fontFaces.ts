// The theme's Google Fonts as `@font-face` rules inside the page. Server-only.
//
// Google's stylesheet is about 1 KB, but it blocks the first paint, and the browser must connect to
// another host first: on a slow phone that takes one to two seconds. So the server reads it once and
// the page holds the rules itself. The font files still come from Google, after the first paint
// (`font-display: swap`). When Google does not answer, the page links the stylesheet as before.
//
// The rules are kept in memory and in Payload's key-value store, so a restart does not ask again.

import type { Payload } from 'payload'

import { pageCssHash } from '../css/pageSheet'

/** Prefix of the keys in Payload's key-value store. */
export const FONT_FACES_KEY_PREFIX = 'payload-canvas:font-faces:'

/** Google answers with WOFF2 files and `unicode-range` only when it knows the browser. */
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const TIMEOUT_MS = 3000
/** After a failure, pages link the stylesheet for this long before the server asks again. */
const RETRY_MS = 5 * 60_000
/** Longer rules stay a stylesheet: a Chinese, Japanese or Korean family has hundreds of files. */
const MAX_LENGTH = 16_000

type Entry = { rules: Promise<string | null>; until: number }
const entries = new Map<string, Entry>()

const FACE = /@font-face\s*\{([^{}]*)\}/g
/** The only properties the page takes over, each with the only values it accepts. */
const PROPERTIES: Record<string, RegExp> = {
  'font-family': /^'[\w -]+'$/,
  'font-style': /^(normal|italic)$/,
  'font-weight': /^\d{1,4}( \d{1,4})?$/,
  'font-stretch': /^[\d.]+%( [\d.]+%)?$/,
  'font-display': /^swap$/,
  src: /^url\(https:\/\/fonts\.gstatic\.com\/[\w./?=&-]+\) format\('woff2'\)$/,
  'unicode-range': /^[U+\dA-Fa-f?, -]+$/,
}

/**
 * Google's stylesheet as short `@font-face` rules. A variable font comes as one rule per weight
 * with the same file: those become one rule with a weight range. Null when a rule is not what
 * Google sends (the text goes into the page, so nothing else may pass).
 */
export function compactFontFaces(css: string): string | null {
  const faces = new Map<string, { weights: number[]; declarations: string[] }>()
  for (const [, body = ''] of css.matchAll(FACE)) {
    const declarations: string[] = []
    let weights: number[] = []
    for (const line of body.split(';')) {
      const at = line.indexOf(':')
      if (at === -1) continue
      const name = line.slice(0, at).trim()
      const value = line.slice(at + 1).trim()
      if (!PROPERTIES[name]?.test(value)) return null
      if (name === 'font-weight') weights = value.split(' ').map(Number)
      else declarations.push(`${name}:${name === 'unicode-range' ? value.replaceAll(', ', ',') : value}`)
    }
    if (weights.length === 0 || !declarations.some((line) => line.startsWith('src:'))) return null
    const key = declarations.join(';')
    const face = faces.get(key)
    if (face) face.weights.push(...weights)
    else faces.set(key, { weights, declarations })
  }
  if (faces.size === 0) return null
  return [...faces.values()]
    .map(({ weights, declarations }) => {
      const [low, high] = [Math.min(...weights), Math.max(...weights)]
      return `@font-face{${declarations.join(';')};font-weight:${low === high ? low : `${low} ${high}`}}`
    })
    .join('\n')
}

async function load(payload: Payload, href: string): Promise<string | null> {
  const key = `${FONT_FACES_KEY_PREFIX}${pageCssHash(href)}`
  // `rules: null`: too long, known from last time.
  const stored = await payload.kv.get<{ rules?: unknown }>(key).catch(() => null)
  if (stored && (typeof stored.rules === 'string' || stored.rules === null)) return stored.rules
  const response = await fetch(href, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Google Fonts answered ${response.status}`)
  const compact = compactFontFaces(await response.text())
  if (!compact) throw new Error('Google Fonts sent rules the page does not take over')
  const rules = compact.length > MAX_LENGTH ? null : compact
  await payload.kv.set(key, { rules }).catch(() => undefined)
  return rules
}

/** The `@font-face` rules behind a Google Fonts address, or null: then link the stylesheet. */
export function googleFontFaces(payload: Payload, href: string, now = Date.now()): Promise<string | null> {
  const known = entries.get(href)
  if (known && now < known.until) return known.rules
  const entry: Entry = { rules: Promise.resolve(null), until: Number.POSITIVE_INFINITY }
  entry.rules = load(payload, href).catch((error: unknown) => {
    entry.until = now + RETRY_MS
    payload.logger.warn({ err: error, msg: '[websiteBuilder] The Google Fonts rules could not be read, so pages link the stylesheet, which shows text later.' })
    return null
  })
  entries.set(href, entry)
  return entry.rules
}
