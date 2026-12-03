// Finds the elements of a block's part on the canvas (the Styles panel's "Style target"), so the
// overlay can outline them. The canvas is same-origin: the admin reads its DOM directly, only for
// the selected block and only while a part is the target.

import type { Rect } from '../../../core/types'
import { STYLE_PART_ATTRIBUTE } from '../../../protocol'

/** A part repeated many times (every tab of a tab list) outlines this many elements at most. */
const MAX_ELEMENTS = 40

const hasSize = (r: DOMRect) => r.width > 0 || r.height > 0

/** The block's first element with a box (a hidden responsive copy comes second). */
function blockElement(doc: Document, blockId: string): Element | null {
  const all = doc.querySelectorAll(`[data-block-id="${CSS.escape(blockId)}"]`)
  for (const el of all) if (hasSize(el.getBoundingClientRect())) return el
  return all[0] ?? null
}

/**
 * The part's elements inside the block, found in this order:
 * 1. elements with the part marker (`STYLE_PART_ATTRIBUTE`), when the renderer adds it;
 * 2. for a styled slot, the slot's own element (`data-slot-owner`, `data-slot`);
 * 3. elements that carry every class of the part (`classes`: its own or inherited classes).
 * Elements inside a nested block belong to that block and are skipped.
 */
export function partElements(doc: Document, blockId: string, part: string, slot: boolean, classes: string): Element[] {
  const block = blockElement(doc, blockId)
  if (!block) return []
  // The block's own element (a slot may share it), or one whose nearest block is this block.
  const own = (el: Element) => el.closest('[data-block-id]') === block
  const inBlock = (selector: string) => {
    const found = block.matches(selector) ? [block] : []
    for (const el of block.querySelectorAll(selector)) {
      if (found.length >= MAX_ELEMENTS) break
      if (own(el)) found.push(el)
    }
    return found
  }
  const marked = inBlock(`[${STYLE_PART_ATTRIBUTE}="${CSS.escape(part)}"]`)
  if (marked.length > 0) return marked
  if (slot) {
    const id = CSS.escape(blockId)
    const name = CSS.escape(part)
    const slotEl = doc.querySelector(`[data-slot-owner="${id}"][data-slot="${name}"]:not([data-slot-empty])`)
    if (slotEl) return [slotEl]
  }
  const tokens = classes.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []
  return inBlock(tokens.map((token) => `.${CSS.escape(token)}`).join('')).filter((el) => slot || el !== block)
}

/** The boxes of the elements that have one, in iframe viewport coordinates. */
export function elementRects(elements: readonly Element[]): Rect[] {
  const out: Rect[] = []
  for (const el of elements) {
    const r = el.getBoundingClientRect()
    if (hasSize(r)) out.push({ x: r.x, y: r.y, width: r.width, height: r.height })
  }
  return out
}
