// How many items a slot shows, for container blocks that number or count their children (a
// carousel's dots, a stacked deck's depth): a collection list or repeat with `as: "none"` puts
// its items straight into the slot, so it counts as its items, not as one child.

import { COLLECTION_LIST_BLOCK, REPEAT_BLOCK } from './blockNames'
import type { Block } from './types'

// `LIST_ITEMS_PROP` and `LIST_EMPTY_SLOT` of bindings.ts, written out: client components (the
// carousel) import this file, and bindings.ts would bring the binding code into the page.
const ITEMS_PROP = '$items'
const EMPTY_SLOT = 'empty'

/** True for a collection list or repeat whose items render straight into its parent (`as: "none"`). */
export function isUnwrappedList(block: Block): boolean {
  return (block.type === COLLECTION_LIST_BLOCK || block.type === REPEAT_BLOCK) && block.props?.as === 'none'
}

/**
 * The number of items a slot shows on the site: each block counts as one, except a collection
 * list or repeat with `as: "none"`, which counts as its loaded items (`loadLayoutData` and the
 * canvas put them on it; none loaded yet counts as 0, and an empty list's "When empty" content
 * counts as one). Hidden blocks count only with `includeHidden` (the canvas shows them).
 */
export function countSlotItems(blocks: readonly Block[] | undefined, options: { includeHidden?: boolean } = {}): number {
  let count = 0
  for (const block of blocks ?? []) {
    if (block.hidden && !options.includeHidden) continue
    if (!isUnwrappedList(block)) {
      count++
      continue
    }
    const items = block.props?.[ITEMS_PROP]
    const n = Array.isArray(items) ? items.length : 0
    count += n > 0 ? n : (block.slots?.[EMPTY_SLOT]?.length ?? 0) > 0 ? 1 : 0
  }
  return count
}
