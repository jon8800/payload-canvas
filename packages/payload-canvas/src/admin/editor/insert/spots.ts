// Where the canvas "+" button goes: between blocks (on the edge nearest the pointer) or inside an
// empty slot. Pure: no DOM, no React. Coordinates are iframe viewport coordinates, like the
// measurement. Slot rules count: a spot is offered only where at least one block type fits.

import { deepestBlockAt } from '../../../core/dropTarget'
import { reachableAt } from '../../../core/layers'
import { getBlockDefinition, placementError, slotNames } from '../../../core/blocks'
import { DEFAULT_SLOT, indexLayout, type IndexedBlock } from '../../../core/tree'
import type { Axis, BlockDefinition, CanvasMeasurement, Layout, Point, Position, Rect } from '../../../core/types'
import { blockRects, slotRect as slotRectOf } from '../measured'

export type InsertSpot = {
  parentId: string | null
  slot: string
  /** Final index of the inserted block in the slot's list. */
  index: number
  /** `between`: on the edge between two blocks. `empty`: inside an empty slot (or an empty page). */
  kind: 'between' | 'empty'
  /** The axis the list flows along. The "+" sits on a horizontal line for `y`, a vertical one for `x`. */
  axis: Axis
  /** Center of the "+" button. */
  at: Point
  /** The edge line (`between`) or the empty slot (`empty`) to highlight. */
  rect: Rect
}

/** Default edge band of a container: near its edge the spot is before or after the container itself. */
export const EDGE_BAND = 12
const LINE = 2
/** Height of the empty page's spot area. */
const EMPTY_PAGE_HEIGHT = 120
/** Size of the "+" button, in iframe pixels at zoom 1. */
export const INSERT_BUTTON = 20
/**
 * A block is too small for the "+" beside it when it is under this many button sizes along the
 * list's axis (48 px at zoom 1)…
 */
const MIN_ALONG = 2.4
/** …and under this many across it (160 px). A one-line text across the page still gets the "+". */
const MIN_ACROSS = 8

export type InsertSpotOptions = {
  /** Width of a container's edge band, in iframe pixels. Default EDGE_BAND. */
  band?: number
  /**
   * The selected block. Its frame, name tag and action bar sit on its edges, so the "+" is not
   * offered on its own top and bottom edges (left and right in a row) when the line would lie
   * within `tolerance` iframe pixels of the edge. A neighbour's edge still offers that spot.
   */
  selected?: { id: string; tolerance: number }
  /** Size of the "+" button in iframe pixels (its screen size divided by the zoom). Default INSERT_BUTTON. */
  button?: number
  /**
   * The block under the pointer, when the caller already ran `deepestBlockAt` for this point and
   * measurement. Saves a second hit test per pointer move.
   */
  hit?: string | null
}

const along = (rect: Rect, axis: Axis) => (axis === 'x' ? rect.width : rect.height)
const across = (rect: Rect, axis: Axis) => (axis === 'x' ? rect.height : rect.width)

/**
 * True when a block is too small for the "+" to sit beside it on `axis` without covering much of
 * it: short along the axis (an icon in a row, a badge) and not wide across it.
 */
export function tooSmallForInsert(rect: Rect, axis: Axis, button = INSERT_BUTTON): boolean {
  return along(rect, axis) < button * MIN_ALONG && across(rect, axis) < button * MIN_ACROSS
}

/** The "+" may cover at most this share of a block, so the block stays easy to click. */
const MAX_COVER = 0.2

/** True when a "+" centered at `at` would cover more than MAX_COVER of a block (an icon beside it). */
function coversBlock(at: Point, rects: Iterable<Rect>, button: number): boolean {
  const half = button / 2
  for (const r of rects) {
    const area = r.width * r.height
    if (area <= 0) continue
    const w = Math.min(at.x + half, r.x + r.width) - Math.max(at.x - half, r.x)
    const h = Math.min(at.y + half, r.y + r.height) - Math.max(at.y - half, r.y)
    if (w > 0 && h > 0 && (w * h) / area > MAX_COVER) return true
  }
  return false
}

export function spotPosition(spot: Pick<InsertSpot, 'parentId' | 'slot' | 'index'>): Position {
  return { parentId: spot.parentId, slot: spot.slot, index: spot.index }
}

/** True when two spots put the "+" at the same place for the same position. */
export function sameSpot(a: InsertSpot | null, b: InsertSpot | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.parentId === b.parentId &&
    a.slot === b.slot &&
    a.index === b.index &&
    a.kind === b.kind &&
    Math.round(a.at.x) === Math.round(b.at.x) &&
    Math.round(a.at.y) === Math.round(b.at.y) &&
    Math.round(a.rect.width) === Math.round(b.rect.width) &&
    Math.round(a.rect.height) === Math.round(b.rect.height)
  )
}

function contains(rect: Rect, p: Point): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
}

function distance(rect: Rect, p: Point): number {
  const dx = Math.max(rect.x - p.x, 0, p.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - p.y, 0, p.y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

const center = (rect: Rect, axis: Axis) => (axis === 'x' ? rect.x + rect.width / 2 : rect.y + rect.height / 2)
const start = (rect: Rect, axis: Axis) => (axis === 'x' ? rect.x : rect.y)
const end = (rect: Rect, axis: Axis) => (axis === 'x' ? rect.x + rect.width : rect.y + rect.height)

/** The layout index of the last layout asked about. Pointer moves ask many times per layout. */
let cached: { layout: Layout; index: Map<string, IndexedBlock> } | null = null
function indexOf(layout: Layout): Map<string, IndexedBlock> {
  if (cached?.layout !== layout) cached = { layout, index: indexLayout(layout) }
  return cached.index
}

/**
 * The spot for a pointer at `p`:
 * 1. Over no block: the empty page, or before/after the nearest top-level block.
 * 2. In the edge band of a container (on its list's axis): before/after the container.
 * 3. In an empty slot of the block under the pointer: inside it.
 * 4. In a filled slot, between children: before/after the nearest child.
 * 5. Otherwise: before/after the block under the pointer, by the pointer's side of its center.
 * A spot whose list accepts no block type moves up to the parent block, and so on. So does a
 * spot beside a block too small for the "+" (`tooSmallForInsert`: an icon, a badge) and a spot
 * whose "+" would cover much of a block: the "+" never takes the clicks of a small block.
 */
export function insertSpotAt(
  layout: Layout,
  blocks: BlockDefinition[],
  measurement: CanvasMeasurement,
  p: Point,
  options: InsertSpotOptions = {},
): InsertSpot | null {
  // Over an open popup only its blocks count (see `reachableAt`).
  measurement = reachableAt(measurement, p)
  const band = options.band ?? EDGE_BAND
  const selected = options.selected
  const button = options.button ?? INSERT_BUTTON
  // Set when the spot under the pointer is on the selected block's edge: no "+" at all then, not
  // one further away (the parent's edge).
  let onSelectedEdge = false
  const index = indexOf(layout)
  // Maps built once per measurement, not on every pointer move.
  const rects = blockRects(measurement)
  const slotRect = (ownerId: string, slot: string) => slotRectOf(measurement, ownerId, slot)
  const axisOf = (ownerId: string | null, slot: string): Axis =>
    ownerId === null ? measurement.rootAxis : (slotRect(ownerId, slot)?.axis ?? 'y')
  const listOf = (ownerId: string | null, slot: string) =>
    ownerId === null ? layout.blocks : (index.get(ownerId)?.block.slots?.[slot] ?? [])
  const acceptsAny = (ownerId: string | null, slot: string) =>
    ownerId === null || blocks.some((def) => placementError(blocks, layout, ownerId, slot, def.type, index) === null)

  /** The spot before (`i`) or after (`i + 1`) child `i` of a list, centered in the gap to its neighbor. */
  const between = (ownerId: string | null, slot: string, i: number, side: 'before' | 'after'): InsertSpot | null => {
    if (!acceptsAny(ownerId, slot)) return null
    const list = listOf(ownerId, slot)
    const axis = axisOf(ownerId, slot)
    const at = side === 'before' ? i : i + 1
    const prev = rects.get(list[at - 1]?.id ?? '')
    const next = rects.get(list[at]?.id ?? '')
    const own = rects.get(list[i]?.id ?? '')
    if (!own) return null
    // Too small for the "+" beside it: none here. The search goes on with the parent.
    if (tooSmallForInsert(own, axis, button)) return null
    // On the list's axis: the middle of the gap, or the edge when there is no neighbor.
    let pos = side === 'before' ? start(own, axis) : end(own, axis)
    if (prev && next) pos = (end(prev, axis) + start(next, axis)) / 2
    if (selected && list[i]?.id === selected.id) {
      const edge = side === 'before' ? start(own, axis) : end(own, axis)
      if (Math.abs(pos - edge) <= selected.tolerance) {
        onSelectedEdge = true
        return null
      }
    }
    // Across the axis: the extent of the block(s) the line touches.
    const cross = [prev, next].filter((r): r is Rect => Boolean(r))
    const lo = Math.min(...cross.map((r) => (axis === 'y' ? r.x : r.y)))
    const hi = Math.max(...cross.map((r) => (axis === 'y' ? r.x + r.width : r.y + r.height)))
    const rect: Rect =
      axis === 'y'
        ? { x: lo, y: pos - LINE / 2, width: hi - lo, height: LINE }
        : { x: pos - LINE / 2, y: lo, width: LINE, height: hi - lo }
    const point = axis === 'y' ? { x: (lo + hi) / 2, y: pos } : { x: pos, y: (lo + hi) / 2 }
    // The button would take the clicks of a block under it (an icon beside the gap).
    if (coversBlock(point, rects.values(), button)) return null
    return { parentId: ownerId, slot, index: at, kind: 'between', axis, at: point, rect }
  }

  /** Before or after `entry`, by the pointer's side of its center. Climbs up while a list accepts nothing. */
  const around = (entry: IndexedBlock | undefined): InsertSpot | null => {
    for (let e = entry; e; e = e.parentId === null ? undefined : index.get(e.parentId)) {
      const rect = rects.get(e.block.id)
      if (!rect) continue
      const axis = axisOf(e.parentId, e.slot)
      const spot = between(e.parentId, e.slot, e.index, p[axis] < center(rect, axis) ? 'before' : 'after')
      if (spot || onSelectedEdge) return spot
    }
    return null
  }

  /** Before or after the child of the list nearest to the pointer. */
  const nearestChild = (ownerId: string | null, slot: string): InsertSpot | null => {
    const list = listOf(ownerId, slot)
    let best: { i: number; d: number; rect: Rect } | null = null
    for (let i = 0; i < list.length; i++) {
      const rect = rects.get(list[i].id)
      if (!rect) continue
      const d = distance(rect, p)
      if (!best || d < best.d) best = { i, d, rect }
    }
    if (!best) return null
    const axis = axisOf(ownerId, slot)
    return between(ownerId, slot, best.i, p[axis] < center(best.rect, axis) ? 'before' : 'after')
  }

  if (layout.blocks.length === 0) {
    // In a page frame the empty layout sits in its outlet, between the fixed regions.
    const root = measurement.root
    const rect = root ? { ...root, height: Math.max(root.height, EMPTY_PAGE_HEIGHT) } : { x: 0, y: 0, width: measurement.viewport.width, height: EMPTY_PAGE_HEIGHT }
    return { parentId: null, slot: DEFAULT_SLOT, index: 0, kind: 'empty', axis: measurement.rootAxis, at: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, rect }
  }

  const hitId = options.hit !== undefined ? options.hit : deepestBlockAt(layout, measurement, p)
  const hit = hitId ? index.get(hitId) : undefined
  if (!hit) return nearestChild(null, DEFAULT_SLOT)

  const names = slotNames(getBlockDefinition(blocks, hit.block.type))
  const hitRect = rects.get(hit.block.id)
  if (names.length > 0 && hitRect) {
    // 2. The container's own edge: before or after the container.
    const axis = axisOf(hit.parentId, hit.slot)
    const size = axis === 'x' ? hitRect.width : hitRect.height
    const zone = Math.min(band, size * 0.2)
    const offset = p[axis] - start(hitRect, axis)
    if (offset < zone || offset > size - zone) {
      const spot = around(hit)
      if (spot || onSelectedEdge) return spot
    }
    for (const name of names) {
      const slot = slotRect(hit.block.id, name)
      const children = hit.block.slots?.[name] ?? []
      // 3. An empty slot under the pointer (its placeholder), or the only slot of an empty container.
      if (children.length === 0 && (slot ? contains(slot.rect, p) : names.length === 1) && acceptsAny(hit.block.id, name)) {
        const rect = slot?.rect ?? hitRect
        return {
          parentId: hit.block.id,
          slot: name,
          index: 0,
          kind: 'empty',
          axis: slot?.axis ?? 'y',
          at: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
          rect,
        }
      }
      // 4. A filled slot under the pointer: between its children.
      if (children.length > 0 && slot && contains(slot.rect, p)) {
        const spot = nearestChild(hit.block.id, name)
        if (spot || onSelectedEdge) return spot
      }
    }
  }
  // 5. Before or after the block itself.
  return around(hit)
}
