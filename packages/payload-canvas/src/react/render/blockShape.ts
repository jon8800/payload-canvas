// The parts of a stored block that a client block component reads: its own data, and only the
// outline of the blocks inside it. Client-safe: no imports at run time.

import type { Block } from '../../core/types'

// `LIST_ITEMS_PROP` of core/bindings.ts and the block names, written out: bindings.ts would bring
// the binding code into the page.
const ITEMS_PROP = '$items'
const LIST_TYPES = new Set(['collectionList', 'repeat'])

/**
 * A block inside a client block, as an outline: id, type, `hidden`, its slots (outlines too), and
 * for a collection list or repeat its `as` and one `{ id }` per loaded item, so `countSlotItems`
 * counts the same. Text, classes, bindings and the loaded documents stay on the server.
 */
function outline(block: Block): Block {
  const out: Block = { id: block.id, type: block.type }
  if (block.hidden) out.hidden = true
  if (LIST_TYPES.has(block.type) && block.props) {
    const props: Record<string, unknown> = {}
    if (block.props.as !== undefined) props.as = block.props.as
    const items = block.props[ITEMS_PROP]
    if (Array.isArray(items)) props[ITEMS_PROP] = items.map((item: unknown) => ({ id: item && typeof item === 'object' ? (item as { id?: unknown }).id : null }))
    out.props = props
  }
  if (block.slots) out.slots = outlineSlots(block.slots)
  return out
}

function outlineSlots(slots: NonNullable<Block['slots']>): NonNullable<Block['slots']> {
  return Object.fromEntries(Object.entries(slots).map(([name, blocks]) => [name, (blocks ?? []).map(outline)]))
}

/**
 * The `block` prop for a component marked with `withBlockShape`: the block's id, type, `hidden`,
 * own props (the same object as the `props` the component gets, so React sends it once) and part
 * classes, and an outline of the blocks in its slots.
 *
 * A client component's props travel in the page's React Server Components payload. The stored
 * block holds every block inside it, with their text and the documents a collection list loaded
 * (a carousel of profiles carries every profile), and the server renders those blocks into `slots`
 * anyway. The outline keeps what a container needs to count and name its children.
 */
export function blockShape(block: Block): Block {
  const out: Block = { id: block.id, type: block.type }
  if (block.hidden) out.hidden = true
  if (block.props) out.props = block.props
  if (block.partClassName) out.partClassName = block.partClassName
  if (block.slots) out.slots = outlineSlots(block.slots)
  return out
}
