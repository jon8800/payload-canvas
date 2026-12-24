// The checks that need no canvas: heading levels, links, names. Pure, unit-tested.

import { dataFields } from '../../../core/fields'
import type { Block, BlockDefinition } from '../../../core/types'
import { isLinkField } from '../../../blocks/link'

/** One heading in page order. `blockId`: the Heading block it comes from, null when a fix cannot change it. */
export type HeadingInfo = { level: number; blockId: string | null; text: string; size: number }

/**
 * Better levels for the page's headings: one h1, and no level left out on the way down. `needsH1`:
 * the document is a page of its own (not a header or a saved section). Returns the block id and
 * its new level for each heading to change. The look stays: size and weight come from classes.
 */
export function headingFixes(headings: readonly HeadingInfo[], needsH1: boolean): Map<string, number> {
  const out = new Map<string, number>()
  const levels = headings.map((h) => h.level)
  const set = (index: number, level: number) => {
    const id = headings[index]!.blockId
    if (!id || level === levels[index]) return
    levels[index] = level
    out.set(id, level)
  }
  if (needsH1 && !levels.includes(1)) {
    // The page title: the largest of the first three headings a fix can change.
    const first = headings.flatMap((h, i) => (h.blockId ? [i] : [])).slice(0, 3)
    const title = first.toSorted((a, b) => headings[b]!.size - headings[a]!.size || a - b)[0]
    if (title !== undefined) set(title, 1)
  }
  // A second h1 becomes a section heading. When one of them cannot change, that one is the title.
  const ones = levels.flatMap((level, i) => (level === 1 ? [i] : []))
  const keep = ones.find((i) => !headings[i]!.blockId) ?? ones[0]
  for (const i of ones) if (i !== keep) set(i, 2)
  // The headings around the current one: the level each had, and the level it has now. Headings
  // that had the same level under the same heading keep one level (three cards stay equal).
  const around: { was: number; now: number }[] = []
  for (const [i, was] of [...levels].entries()) {
    while (around.length > 0 && around.at(-1)!.was > was) around.pop()
    const same = around.at(-1)?.was === was ? around.pop()! : null
    const parent = around.at(-1)
    set(i, same ? same.now : parent ? Math.min(was, parent.now + 1) : was)
    around.push({ was, now: levels[i]! })
  }
  for (const [id, level] of out) if (headings.find((h) => h.blockId === id)?.level === level) out.delete(id)
  return out
}

export type LinkSpot = { path: string; value: Record<string, unknown>; collections: string[] }

const record = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

/** Every link prop of a block with a value or an empty slot for one: a button's link, each menu item's. */
export function linkSpots(block: Block, definition: BlockDefinition | undefined): LinkSpot[] {
  const out: LinkSpot[] = []
  const walk = (fields: readonly unknown[], data: Record<string, unknown>, path: string) => {
    for (const field of dataFields(fields)) {
      const here = path ? `${path}.${field.name}` : field.name
      const value = data[field.name]
      if (isLinkField(field)) {
        const reference = dataFields(field.fields ?? []).find((f) => f.name === 'reference') as { relationTo?: string | string[] } | undefined
        out.push({ path: here, value: record(value) ?? {}, collections: [reference?.relationTo ?? []].flat() })
      } else if (field.type === 'array' && Array.isArray(value)) {
        value.forEach((row, i) => walk(field.fields ?? [], record(row) ?? {}, `${here}.${i}`))
      } else if (field.type === 'group') walk(field.fields ?? [], record(value) ?? {}, here)
    }
  }
  walk(definition?.fields ?? [], block.props ?? {}, '')
  return out
}

/** Where a link value goes: nowhere, an address, or a document. */
export function linkTarget(value: Record<string, unknown>): { kind: 'empty' } | { kind: 'url'; url: string } | { kind: 'document' } {
  if (value.type === 'reference') return value.reference ? { kind: 'document' } : { kind: 'empty' }
  const url = typeof value.url === 'string' ? value.url.trim() : ''
  return url === '' || url === '#' || /^https?:\/\/$/.test(url) ? { kind: 'empty' } : { kind: 'url', url }
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Words that say nothing about where a link goes. */
const FILLER = new Set(['the', 'a', 'an', 'our', 'us', 'your', 'my', 'to', 'of', 'and', 'in', 'on', 'for', 'more', 'see', 'view', 'read', 'learn', 'get', 'go', 'all', 'now', 'page', 'here', 'click'])

const stem = (word: string) => (word.length > 4 ? word.replace(/(ies|ing|es|s)$/, '') : word)

/** How well a page fits some words: the share of the page name's words they contain, 0 to 1. */
function fit(wanted: ReadonlySet<string>, name: string): number {
  const own = words(name).filter((w) => !FILLER.has(w)).map(stem)
  return own.length === 0 ? 0 : own.filter((w) => wanted.has(w)).length / own.length
}

export type PageOption = { collection: string; id: string | number; title: string; slug: string }

/**
 * The page a link with this text most likely means ("Contact us" → "Contact"). Null when no page,
 * or more than one, fits: a wrong guess is worse than none.
 */
export function pageFor(text: string, pages: readonly PageOption[]): PageOption | null {
  const wanted = new Set(words(text).filter((w) => !FILLER.has(w)).map(stem))
  if (wanted.size === 0) return null
  const scored = pages
    .map((page) => ({ page, score: Math.max(fit(wanted, page.title), fit(wanted, page.slug)), extra: Math.abs(words(page.title).length - wanted.size) }))
    .filter((s) => s.score === 1)
    .toSorted((a, b) => a.extra - b.extra)
  const [best, second] = scored
  return best && (!second || second.extra > best.extra) ? best.page : null
}

/** Edits to turn one text into the other. */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]!
}

/** The option closest to a broken one ("/contct" → "contact"), or null when nothing is close. */
export function closest<T>(wanted: string, options: readonly T[], textOf: (option: T) => string): T | null {
  const target = wanted.toLowerCase()
  const scored = options
    .map((option) => ({ option, distance: editDistance(target, textOf(option).toLowerCase()) }))
    .toSorted((a, b) => a.distance - b.distance)
  const [best, second] = scored
  if (!best || best.distance > Math.max(1, Math.floor(target.length / 4))) return null
  return second && second.distance === best.distance ? null : best.option
}

/** "Bike shop, front.JPG" → "Bike shop front". Empty for camera names ("IMG_2041"). */
export function altFromName(filename: string): string {
  const name = filename.replace(/\.[a-z0-9]+$/i, '').replace(/[-_.,]+/g, ' ').replace(/\s+/g, ' ').trim()
  const useful = words(name).filter((w) => !/^(\d+|img|dsc|dscn|pxl|screenshot|screen|shot|image|photo|picture|untitled|whatsapp|unsplash|copy|final|\d+x\d+|[a-f0-9]{8,})$/.test(w))
  if (useful.length < 2) return ''
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** The first `max` characters of a text, ended at a sentence or a word. */
export function summaryOf(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max + 1)
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  if (sentence > max * 0.5) return cut.slice(0, sentence + 1)
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–-]+$/, '')}…`
}
/** True when a text prop holds nothing, in no locale: only then may a fix delete the block. */
export function emptyInEveryLocale(block: Block, prop: string): boolean {
  return [block.props, ...Object.values(block.locales ?? {})].every((props) => String(props?.[prop] ?? '').trim() === '')
}
