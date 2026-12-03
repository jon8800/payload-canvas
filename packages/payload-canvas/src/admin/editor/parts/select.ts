// Parts of the page frame that show other builder documents (`part(…)` in the app's frame), such
// as the site's header and footer. Pure parts first (no DOM), so the tests run in Node.

import type { CanvasMeasurement, FramePartRect, Point, Rect } from '../../../core/types'
import { rectContains } from '../../../protocol'

/** A frame part without its box: what the editor hovers and selects. */
export type FramePartRef = Omit<FramePartRect, 'rect'>

export const samePart = (a: FramePartRef | null, b: FramePartRef | null) =>
  a === b || (a !== null && b !== null && a.collection === b.collection && a.id === b.id)

/**
 * The frame part under a point (iframe viewport coordinates), or null. The smallest box wins.
 * Points inside the layout outlet never count: the layout's blocks own them.
 */
export function partAt(measurement: CanvasMeasurement, point: Point): FramePartRef | null {
  if (measurement.root && rectContains(measurement.root, point.x, point.y)) return null
  let best: { part: FramePartRect; area: number } | null = null
  for (const part of measurement.parts ?? []) {
    if (!rectContains(part.rect, point.x, point.y)) continue
    const area = part.rect.width * part.rect.height
    if (!best || area < best.area) best = { part, area }
  }
  if (!best) return null
  const { rect: _rect, ...ref } = best.part
  return ref
}

/** The box of a part on the canvas: the largest of its visible elements. */
export function partRect(parts: readonly FramePartRect[] | undefined, ref: FramePartRef | null): Rect | null {
  if (!ref) return null
  let best: Rect | null = null
  for (const part of parts ?? []) {
    if (part.collection !== ref.collection || part.id !== ref.id) continue
    if (!best || part.rect.width * part.rect.height > best.width * best.height) best = part.rect
  }
  return best
}
