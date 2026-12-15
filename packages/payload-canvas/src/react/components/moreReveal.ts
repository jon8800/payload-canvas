/*
  The reveal of a "Load more" list (`paginate: "more"`, `moreReveal`): how the next batch comes in.

  - `rise` (default): each new item fades in and rises a little, in reading order, a short stagger
    apart. The list's bottom edge sweeps down to its new height, so the new rows are uncovered
    from the top, and the button rides that edge down instead of jumping.
  - `fade`: the same, without the rise.
  - `none`: the items show at once.

  The motion runs on the Web Animations API, layered over whatever the item already does: the
  rise is added to the item's own `translate` (an item that rises as it scrolls in keeps doing
  so), and the fade sits on top of its opacity. Tune it with CSS variables on the list (or any
  ancestor): `--more-duration` (400ms), `--more-stagger` (40ms), `--more-distance` (1rem) and
  `--more-ease`. While an item enters it carries `data-entering` and `--more-index` (its place in
  the stagger, from 0), for a site's own extra styling. Under `prefers-reduced-motion: reduce`
  every reveal is instant.

  Pure helpers here (no DOM), so they are tested in Node; `MoreList` runs them.
*/

export type MoreReveal = 'rise' | 'fade' | 'none'

export const MORE_REVEALS: readonly MoreReveal[] = ['rise', 'fade', 'none']

/** A `moreReveal` prop as a reveal: `rise` for anything unknown. */
export const moreRevealOf = (value: unknown): MoreReveal => (value === 'fade' || value === 'none' ? value : 'rise')

/** The attribute an item carries while it enters. */
export const MORE_ENTERING_ATTRIBUTE = 'data-entering'

/** The default duration of one item's entrance and of the edge's sweep, in ms (`--more-duration`). */
export const MORE_DURATION = 400

/** The default delay between two items, in ms (`--more-stagger`). */
export const MORE_STAGGER = 40

/** The default rise (`--more-distance`). */
export const MORE_DISTANCE = '1rem'

/** The stagger stops counting here: the item at this place and every later one start together. */
export const MORE_STAGGER_CAP = 8

/** The default ease: a quick start that settles softly (an exponential ease-out). */
export const MORE_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)'

/** A CSS time (`400ms`, `.4s`) in ms; `fallback` for anything else. */
export function cssTimeMs(value: string | null | undefined, fallback: number): number {
  const match = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(value ?? '')
  if (!match) return fallback
  const n = Number(match[1]) * (match[2] === 's' ? 1000 : 1)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

/** A CSS length for the rise (`1rem`, `24px`, `0`); `fallback` for anything else. */
export function cssLength(value: string | null | undefined, fallback: string): string {
  const text = (value ?? '').trim()
  if (text === '0') return '0px'
  return /^-?[\d.]+(px|rem|em|vh|svh|dvh|vw|%)$/.test(text) ? text : fallback
}

/** The reveal's timing, from the list's computed CSS variables. */
export type RevealTiming = { duration: number; stagger: number; distance: string; ease: string }

/** Reads `--more-duration`, `--more-stagger`, `--more-distance` and `--more-ease`; `fade` never rises. */
export function revealTiming(read: (name: string) => string, reveal: MoreReveal): RevealTiming {
  return {
    duration: cssTimeMs(read('--more-duration'), MORE_DURATION),
    stagger: cssTimeMs(read('--more-stagger'), MORE_STAGGER),
    distance: reveal === 'fade' ? '0px' : cssLength(read('--more-distance'), MORE_DISTANCE),
    ease: read('--more-ease').trim() || MORE_EASE,
  }
}

/** An item's box on screen, enough to put items in reading order. */
export type RevealBox = { top: number; left: number; right: number; height: number }

/**
 * The new items in reading order (row by row, then along the row; right to left with `rtl`): their
 * indexes in `boxes`. A grid can place items away from their source order (CSS `order`, dense
 * flow), so the stagger follows what the eye sees. Two items share a row when their tops are
 * within a quarter of the shorter one's height.
 */
export function readingOrder(boxes: RevealBox[], rtl = false): number[] {
  const indexes = boxes.map((_, at) => at)
  const sameRow = (a: RevealBox, b: RevealBox) => Math.abs(a.top - b.top) <= Math.max(Math.min(a.height, b.height) / 4, 2)
  return indexes.toSorted((a, b) => {
    const boxA = boxes[a]!
    const boxB = boxes[b]!
    if (!sameRow(boxA, boxB)) return boxA.top - boxB.top
    return rtl ? boxB.right - boxA.right : boxA.left - boxB.left
  })
}

/**
 * Each new item's place in the stagger (`--more-index`), by its index among the new items.
 * Items the eye cannot see (below `viewportBottom`, or hidden: no height) take the cap, so they
 * never hold up the ones on screen.
 */
export function staggerIndexes(boxes: RevealBox[], viewportBottom: number, rtl = false): number[] {
  const out = boxes.map(() => MORE_STAGGER_CAP)
  let place = 0
  for (const at of readingOrder(boxes, rtl)) {
    const box = boxes[at]!
    if (box.height <= 0 || box.top >= viewportBottom) continue
    out[at] = Math.min(place++, MORE_STAGGER_CAP)
  }
  return out
}
