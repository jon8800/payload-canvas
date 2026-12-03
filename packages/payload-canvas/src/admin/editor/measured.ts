// Lookups into one canvas measurement. A large page has hundreds of blocks and slots, and the
// overlay and the "+" read rects many times per measurement, so the lists become maps once.
// Pure: no DOM, no React.

import type { CanvasMeasurement, Rect, SlotRect } from '../../core/types'

type Index = { blocks: Map<string, Rect>; slots: Map<string, SlotRect> }

const indexes = new WeakMap<CanvasMeasurement, Index>()

const hasSize = (rect: Rect) => rect.width > 0 || rect.height > 0

const slotKey =(ownerId: string, slot: string) => `${ownerId}\u0000${slot}`

function indexOf(measurement: CanvasMeasurement): Index {
  let index = indexes.get(measurement)
  if (index) return index
  // A block shown twice (a mobile and a desktop copy) keeps its first rect that has a size.
  const blocks = new Map<string, Rect>()
  for (const { id, rect } of measurement.blocks) {
    const known = blocks.get(id)
    if (!known || (!hasSize(known) && hasSize(rect))) blocks.set(id, rect)
  }
  const slots = new Map<string, SlotRect>()
  for (const slot of measurement.slots) {
    const key = slotKey(slot.ownerId, slot.slot)
    if (!slots.has(key)) slots.set(key, slot)
  }
  index = { blocks, slots }
  indexes.set(measurement, index)
  return index
}

/** Every measured block's rect by id. */
export function blockRects(measurement: CanvasMeasurement): ReadonlyMap<string, Rect> {
  return indexOf(measurement).blocks
}

/** The measured rect of a block, if it is on the canvas. */
export function blockRect(measurement: CanvasMeasurement | null | undefined, id: string | null | undefined): Rect | undefined {
  return measurement && id ? indexOf(measurement).blocks.get(id) : undefined
}

/** The measured slot of a block, if it is on the canvas. */
export function slotRect(measurement: CanvasMeasurement, ownerId: string, slot: string): SlotRect | undefined {
  return indexOf(measurement).slots.get(slotKey(ownerId, slot))
}
