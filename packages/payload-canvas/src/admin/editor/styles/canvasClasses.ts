// Whether a block's component puts the block's classes on the page. RenderLayout adds the marker
// class (`builder-css`) to the `className` it gives each component. When no element of the block
// has the marker, the component drops `className`, and no change in the Styles panel can show.

import { BUILDER_CSS_CLASS } from '../../../css/marker'
import { STYLE_PART_ATTRIBUTE } from '../../../protocol'

/** Stand-ins the canvas shows instead of the component: a block without a component, a server block that loads or failed. */
const STAND_IN = '[data-builder-unknown], [data-builder-server], [data-builder-loading]'

/**
 * True when the block's element on the canvas, or an element inside it, has the marker class.
 * Elements of child blocks, of parts and of list copies do not count. False when none has it.
 * Null when the canvas does not show the block's component. Ask only for a block with classes:
 * without them no element gets the marker.
 */
export function classesOnCanvas(doc: ParentNode | null | undefined, blockId: string): boolean | null {
  if (!doc) return null
  const elements = Array.from(doc.querySelectorAll(`[data-block-id="${blockId.replace(/["\\]/g, '\\$&')}"]`)).filter((el) => !el.matches(STAND_IN))
  if (elements.length === 0) return null
  return elements.some(carriesClasses)
}

const marked = (el: Element) => el.classList.contains(BUILDER_CSS_CLASS) && !el.hasAttribute(STYLE_PART_ATTRIBUTE)

function carriesClasses(block: Element): boolean {
  if (marked(block)) return true
  for (const el of Array.from(block.querySelectorAll(`.${BUILDER_CSS_CLASS}`))) {
    if (!marked(el) || el.closest('[data-block-id]') !== block) continue
    const copy = el.closest('[data-builder-repeat]')
    if (copy && block.contains(copy)) continue
    return true
  }
  return false
}
