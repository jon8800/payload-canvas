import type { Axis, Block, CanvasMeasurement, FramePartRect, LayerRect, Rect, RegionRect, SlotRect } from '../../core'

import { LAYOUT_ROOT_ATTRIBUTE, PART_ATTRIBUTE, PART_ID_ATTRIBUTE, PART_LABEL_ATTRIBUTE, REGION_ATTRIBUTE } from '../render/regions'
import { inTopLayer, TOP_LAYER_SELECTOR } from './controls'

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
const sameLayer = (a: { layer?: number }, b: { layer?: number }) => a.layer === b.layer

/** True when two measurements are equal. Stops at the first difference (scrolling changes `scroll` first). */
export function sameMeasurement(a: CanvasMeasurement | null, b: CanvasMeasurement): boolean {
  if (!a) return false
  if (a.scroll.x !== b.scroll.x || a.scroll.y !== b.scroll.y || a.documentHeight !== b.documentHeight) return false
  if (a.viewport.width !== b.viewport.width || a.viewport.height !== b.viewport.height || a.rootAxis !== b.rootAxis) return false
  if (a.blocks.length !== b.blocks.length || a.slots.length !== b.slots.length) return false
  for (let i = 0; i < a.blocks.length; i++) {
    if (a.blocks[i].id !== b.blocks[i].id || !sameRect(a.blocks[i].rect, b.blocks[i].rect) || !sameLayer(a.blocks[i], b.blocks[i])) return false
  }
  for (let i = 0; i < a.slots.length; i++) {
    const x = a.slots[i]
    const y = b.slots[i]
    if (x.ownerId !== y.ownerId || x.slot !== y.slot || x.axis !== y.axis || x.empty !== y.empty || !sameRect(x.rect, y.rect) || !sameLayer(x, y)) return false
  }
  if (Boolean(a.root) !== Boolean(b.root) || (a.root && b.root && !sameRect(a.root, b.root))) return false
  const ra = a.regions ?? []
  const rb = b.regions ?? []
  if (ra.length !== rb.length) return false
  for (let i = 0; i < ra.length; i++) {
    if (ra[i].name !== rb[i].name || !sameRect(ra[i].rect, rb[i].rect)) return false
  }
  const pa = a.parts ?? []
  const pb = b.parts ?? []
  if (pa.length !== pb.length) return false
  for (let i = 0; i < pa.length; i++) {
    if (pa[i].collection !== pb[i].collection || pa[i].id !== pb[i].id || pa[i].label !== pb[i].label || !sameRect(pa[i].rect, pb[i].rect)) return false
  }
  const la = a.layers ?? []
  const lb = b.layers ?? []
  if (la.length !== lb.length) return false
  for (let i = 0; i < la.length; i++) {
    if (la[i].ownerId !== lb[i].ownerId || !sameRect(la[i].rect, lb[i].rect)) return false
  }
  return true
}

function toRect(r: DOMRect): Rect {
  return { x: r.x, y: r.y, width: r.width, height: r.height }
}

/** The smallest rect around all the rects that have a size. Null when none has. */
export function unionRect(rects: readonly Rect[]): Rect | null {
  const sized = rects.filter((r) => r.width > 0 || r.height > 0)
  if (sized.length === 0) return null
  const left = Math.min(...sized.map((r) => r.x))
  const top = Math.min(...sized.map((r) => r.y))
  const right = Math.max(...sized.map((r) => r.x + r.width))
  const bottom = Math.max(...sized.map((r) => r.y + r.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Reads an element's computed style. */
type StyleOf = (el: Element) => CSSStyleDeclaration

/**
 * `getComputedStyle` with one result per element for one measure pass. A container is a block,
 * an ancestor that may clip and a slot, so the pass would ask for its style up to three times.
 * The declarations are live, so a cached one still reads the current values.
 */
export function styleCache(read: StyleOf = getComputedStyle): StyleOf {
  const styles = new Map<Element, CSSStyleDeclaration>()
  return (el) => {
    let style = styles.get(el)
    if (!style) {
      style = read(el)
      styles.set(el, style)
    }
    return style
  }
}

/**
 * The element's box. An element with `display: contents` (a repeat without a wrapper, or a block
 * with the `contents` class) has no box of its own: it gets the box around its children.
 */
function boxOf(el: Element, styleOf: StyleOf): Rect {
  const own = toRect(el.getBoundingClientRect())
  if (own.width > 0 || own.height > 0 || styleOf(el).display !== 'contents') return own
  return unionRect(Array.from(el.children, (child) => boxOf(child, styleOf))) ?? own
}

/** The area children may show in, by its edges. A missing edge does not clip. */
export type ClipArea = { left: number; top: number; right: number; bottom: number }

const NO_CLIP: ClipArea = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }

/** The part of `rect` inside `area`. Outside it: an empty rect on the area's nearest edge. */
export function clipRect(rect: Rect, area: ClipArea | null): Rect {
  if (!area) return rect
  const left = Math.min(Math.max(rect.x, area.left), area.right)
  const top = Math.min(Math.max(rect.y, area.top), area.bottom)
  const right = Math.max(Math.min(rect.x + rect.width, area.right), left)
  const bottom = Math.max(Math.min(rect.y + rect.height, area.bottom), top)
  if (left === rect.x && top === rect.y && right === rect.x + rect.width && bottom === rect.y + rect.height) return rect
  return { x: left, y: top, width: right - left, height: bottom - top }
}

const intersect = (a: ClipArea, b: ClipArea): ClipArea => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

/** A fixed element and an open modal or popover (the top layer) escape the clipping of their ancestors. */
function escapesClip(el: Element, style: CSSStyleDeclaration): boolean {
  return style.position === 'fixed' || inTopLayer(el)
}

/**
 * The open popups on the canvas (top-layer elements), outermost first, and a function that gives
 * the index of the innermost one around an element (-1 on the page).
 */
function findLayers(root: HTMLElement): { layers: LayerRect[]; layerOf: (el: Element) => number } {
  let elements: Element[] = []
  try {
    elements = Array.from(root.querySelectorAll(TOP_LAYER_SELECTOR))
  } catch {
    // A browser without the selectors has no layers.
  }
  const layers = elements.map((el) => ({
    ownerId: el.closest<HTMLElement>('[data-block-id]')?.dataset.blockId ?? null,
    rect: toRect(el.getBoundingClientRect()),
  }))
  const layerOf = (el: Element) => {
    for (let i = elements.length - 1; i >= 0; i--) if (elements[i]!.contains(el)) return i
    return -1
  }
  return { layers, layerOf }
}

/** `{ layer }` for an element in a layer, else nothing: a measurement without popups stays as it was. */
const layerField = (index: number) => (index < 0 ? {} : { layer: index })

/**
 * The area each element's children show in: its ancestors' boxes that clip their overflow
 * (`overflow` other than `visible`), up to `root`. A carousel's viewport hides the slides outside
 * it, so their rects shrink to the visible part (empty when hidden), and the pointer never finds
 * a hidden slide. Cached per measurement.
 */
function createClipper(root: HTMLElement, styleOf: StyleOf, onPinned: () => void) {
  const areas = new Map<Element, ClipArea | null>()
  const areaInside = (el: Element | null): ClipArea | null => {
    if (!el || el === root || !root.contains(el)) return null
    const cached = areas.get(el)
    if (cached !== undefined) return cached
    const style = styleOf(el)
    if (style.position === 'fixed' || style.position === 'sticky') onPinned()
    const outer = escapesClip(el, style) ? null : areaInside(el.parentElement)
    let area = outer
    if (style.display !== 'contents' && (style.overflowX !== 'visible' || style.overflowY !== 'visible')) {
      const box = el.getBoundingClientRect()
      const own: ClipArea = {
        ...NO_CLIP,
        ...(style.overflowX !== 'visible' ? { left: box.left, right: box.right } : {}),
        ...(style.overflowY !== 'visible' ? { top: box.top, bottom: box.bottom } : {}),
      }
      area = outer ? intersect(own, outer) : own
    }
    areas.set(el, area)
    return area
  }
  /** The element's box, clipped by the ancestors that clip it. */
  return (el: Element): Rect => {
    const box = boxOf(el, styleOf)
    const style = styleOf(el)
    if (style.position === 'fixed' || style.position === 'sticky') onPinned()
    return escapesClip(el, style) ? box : clipRect(box, areaInside(el.parentElement))
  }
}

/** Measurements where an element does not scroll with the page (see `scrollsWithPage`). */
const pinned = new WeakSet<CanvasMeasurement>()

/**
 * True when a page scroll moves every measured rect by the same distance: no fixed or sticky
 * element, open popup or page frame (its header may be sticky).
 */
export const scrollsWithPage = (measurement: CanvasMeasurement): boolean => !pinned.has(measurement)

/**
 * True when two trees differ only in block props: the same blocks in the same places, with the same
 * classes, attributes and visibility. The unchanged parts of the two share their objects.
 */
export function onlyPropsChanged(a: readonly Block[], b: readonly Block[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((before, i) => {
    const after = b[i]!
    if (before === after) return true
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Block>) {
      if (key !== 'props' && key !== 'slots' && before[key] !== after[key]) return false
    }
    const slots = Object.keys(before.slots ?? {})
    return slots.length === Object.keys(after.slots ?? {}).length && slots.every((slot) => onlyPropsChanged(before.slots![slot] ?? [], after.slots?.[slot] ?? []))
  })
}

/** The direction children flow in: from flex direction or the number of grid columns. */
export function axisOf(el: Element, styleOf: StyleOf = getComputedStyle): Axis {
  const style = styleOf(el)
  // No box of its own: its children flow in the parent.
  if (style.display === 'contents' && el.parentElement) return axisOf(el.parentElement, styleOf)
  if (style.display.includes('flex')) return style.flexDirection.startsWith('row') ? 'x' : 'y'
  if (style.display.includes('grid')) {
    return style.gridTemplateColumns.split(' ').filter(Boolean).length > 1 ? 'x' : 'y'
  }
  return 'y'
}

/**
 * Measures every block and slot under `root`, in iframe viewport coordinates.
 * An empty slot has two marked elements: the container and the placeholder inside it.
 * The placeholder wins, so the drop target sees `empty: true`.
 */
export function measure(root: HTMLElement): CanvasMeasurement {
  const styleOf = styleCache()
  let isPinned = false
  const visibleBox = createClipper(root, styleOf, () => {
    isPinned = true
  })
  const { layers, layerOf } = findLayers(root)
  // An open popup's block takes its box, so its outline, name and action bar frame the box.
  const layerBox = new Map(layers.flatMap((layer) => (layer.ownerId ? [[layer.ownerId, layer.rect] as const] : [])))
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'), (el) => {
    const id = el.dataset.blockId ?? ''
    return { id, rect: layerBox.get(id) ?? visibleBox(el), ...layerField(layerOf(el)) }
  })

  const slots = new Map<string, SlotRect>()
  for (const el of root.querySelectorAll<HTMLElement>('[data-slot-owner]')) {
    const ownerId = el.dataset.slotOwner ?? ''
    const slot = el.dataset.slot ?? 'children'
    const key = `${ownerId}\u0000${slot}`
    const empty = el.dataset.slotEmpty !== undefined
    if (slots.get(key)?.empty && !empty) continue
    // An empty placeholder takes the container's axis, so the drop indicator matches the layout.
    const axis = empty && el.parentElement ? axisOf(el.parentElement, styleOf) : axisOf(el, styleOf)
    slots.set(key, { ownerId, slot, rect: visibleBox(el), axis, empty, ...layerField(layerOf(el)) })
  }

  // In a page frame the layout fills its outlet, not the whole canvas: the root list's axis and
  // box come from the outlet, so fixed regions never count as part of the layout.
  const outlet = root.querySelector<HTMLElement>(`[${LAYOUT_ROOT_ATTRIBUTE}]`)
  const regions: RegionRect[] = []
  const parts: FramePartRect[] = []
  if (outlet) {
    for (const el of root.querySelectorAll<HTMLElement>(`[${REGION_ATTRIBUTE}]`)) {
      const rect = el.getBoundingClientRect()
      // Hidden copies (a mobile and a desktop version of one header) are left out.
      if (rect.width === 0 && rect.height === 0) continue
      regions.push({ name: el.getAttribute(REGION_ATTRIBUTE) ?? '', rect: toRect(rect) })
    }
    // Parts that show other builder documents (the site's header and footer).
    for (const el of root.querySelectorAll<HTMLElement>(`[${PART_ATTRIBUTE}]`)) {
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      const collection = el.getAttribute(PART_ATTRIBUTE) ?? ''
      const id = el.getAttribute(PART_ID_ATTRIBUTE) ?? ''
      if (!collection || !id) continue
      parts.push({ collection, id, label: el.getAttribute(PART_LABEL_ATTRIBUTE) || collection, rect: toRect(rect) })
    }
  }

  const measurement: CanvasMeasurement = {
    blocks,
    slots: [...slots.values()],
    rootAxis: axisOf(outlet ?? root, styleOf),
    ...(outlet ? { root: toRect(outlet.getBoundingClientRect()), regions, ...(parts.length > 0 ? { parts } : {}) } : {}),
    ...(layers.length > 0 ? { layers } : {}),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scroll: { x: window.scrollX, y: window.scrollY },
    documentHeight: document.documentElement.scrollHeight,
  }
  if (isPinned || outlet || layers.length > 0) pinned.add(measurement)
  return measurement
}
