// The Layers tree as data: its rows, the search filter, the "collapse to top sections" set and
// the blocks with broken bindings. Pure: no DOM, no React.

import { AB_TEST_BLOCK } from '../../abtests/shared'
import { orderedSlots, slotNames } from '../../core/blocks'
import { bindingPaths, scopeSources, visibilityFieldPaths } from '../../core/bindings'
import { COLLECTION_LIST_BLOCK, REPEAT_BLOCK } from '../../core/blockNames'
import { walkBlocks } from '../../core/tree'
import type { Block, BindingField, BlockDefinition, Layout } from '../../core/types'
import { blockPreview, blockSummary, childrenOf, contentsHint, customLabel, typeName } from './names'
import { findBindingField } from './templates/binding'

export type OutlineRowData = {
  block: Block
  depth: number
  container: boolean
  open: boolean
  childCount: number
  /** The preview text after the name. Empty when the parent row already shows the same text. */
  text: string
  /** The name from the parent slot's `itemLabel` ("Slide 2"), for a child without a name of its own. */
  itemName: string | null
  /** Shown only because a block inside it matches the search. */
  dim: boolean
}

/** The rows a search shows: the matching blocks and every block around them. */
export type LayersSearch = {
  /** Ids of the blocks that match. */
  matches: ReadonlySet<string>
  /** Ids of the matching blocks and their ancestors. */
  shown: ReadonlySet<string>
}

/** Definitions by type, built once per definitions list. Pointer moves and renders ask often. */
const definitionMaps = new WeakMap<readonly BlockDefinition[], Map<string, BlockDefinition>>()

export function definitionMap(blocks: readonly BlockDefinition[]): Map<string, BlockDefinition> {
  let map = definitionMaps.get(blocks)
  if (!map) {
    map = new Map(blocks.map((def) => [def.type, def]))
    definitionMaps.set(blocks, map)
  }
  return map
}

/**
 * True when an unnamed container's row shows its preview (its first heading or text inside), false
 * when it shows what it holds instead. The text belongs to the closest container: a row of cards
 * whose first card starts with "Fast pages" shows "3 × Article", and the card shows "Fast pages".
 * "Section · Our services" > "Stack · Our services" says the same thing twice, and a bare "Stack"
 * says nothing.
 */
function ownsPreview(block: Block, preview: string, parentText: string, definitions: Map<string, BlockDefinition>): boolean {
  if (!preview || preview === parentText) return false
  // A named A/B test shows its name.
  if (block.type === AB_TEST_BLOCK) return true
  const first = childrenOf(block)[0]
  const firstIsContainer = first !== undefined && slotNames(definitions.get(first.type)).length > 0
  return !(firstIsContainer && blockPreview(first) === preview)
}

/** "Slide 2", or "Version B" for an item label with `{letter}`. */
const itemNameOf = (itemLabel: string, index: number) => (itemLabel.includes('{letter}') ? itemLabel.replace('{letter}', String.fromCharCode(65 + index)) : `${itemLabel} ${index + 1}`)

/**
 * Visible rows, depth first. Children of collapsed containers are left out. With a search, only
 * the shown blocks are rows, and every row around a match is open (collapsed or not).
 */
export function visibleRows(
  blocks: readonly BlockDefinition[],
  layout: Layout,
  collapsed: ReadonlySet<string>,
  search: LayersSearch | null = null,
): OutlineRowData[] {
  const definitions = definitionMap(blocks)
  const labelOf = (type: string) => definitions.get(type)?.label ?? type
  const out: OutlineRowData[] = []
  const visit = (list: Block[], depth: number, parentText: string, itemLabel?: string) => {
    list.forEach((block, i) => {
      if (search && !search.shown.has(block.id)) return
      const definition = definitions.get(block.type)
      const container = slotNames(definition).length > 0
      const children = childrenOf(block)
      const open = search ? children.some((child) => search.shown.has(child.id)) : !collapsed.has(block.id)
      const preview = blockPreview(block)
      const text = container && !customLabel(block) && !ownsPreview(block, preview, parentText, definitions) ? contentsHint(block, labelOf) : preview
      const itemName = itemLabel ? itemNameOf(itemLabel, i) : null
      const dim = search !== null && !search.matches.has(block.id)
      out.push({ block, depth, container, open, childCount: children.length, text, itemName, dim })
      if (!open) return
      // Slot by slot, in the definition's order (not the stored key order), so each slot numbers its own items.
      for (const [slot, items] of orderedSlots(block, definition)) visit(items, depth + 1, text, definition?.slots?.[slot]?.itemLabel)
    })
  }
  visit(layout.blocks, 0, '')
  return out
}

/**
 * The blocks whose name, type, text or item name ("Slide 2") hold every word of the query, and
 * their ancestors. Case does not count. Null for an empty query (no search).
 */
export function searchLayers(
  blocks: readonly BlockDefinition[],
  layout: Layout,
  query: string,
  labelOf: (type: string) => string,
): LayersSearch | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  const definitions = definitionMap(blocks)
  const matches = new Set<string>()
  const shown = new Set<string>()
  const path: string[] = []
  const visit = (list: Block[], itemLabel?: string) => {
    list.forEach((block, i) => {
      const label = labelOf(block.type)
      const text = [blockSummary(block, label), typeName(block, label), label, block.type, itemLabel ? itemNameOf(itemLabel, i) : '']
        .join('\n')
        .toLowerCase()
      if (words.every((word) => text.includes(word))) {
        matches.add(block.id)
        shown.add(block.id)
        for (const id of path) shown.add(id)
      }
      if (!block.slots) return
      const definition = definitions.get(block.type)
      path.push(block.id)
      for (const [slot, items] of orderedSlots(block, definition)) visit(items, definition?.slots?.[slot]?.itemLabel)
      path.pop()
    })
  }
  visit(layout.blocks)
  return { matches, shown }
}

/**
 * The collapsed set that shows the page's top sections and nothing inside them. The top sections
 * are the root blocks; when the layout has one root block with children (a page wrapper), they
 * are that block's children, so the wrapper stays open.
 */
export function topSectionsCollapsed(layout: Layout): Set<string> {
  const only = layout.blocks.length === 1 ? layout.blocks[0] : undefined
  const wrapper = only && childrenOf(only).length > 0 ? only.id : null
  const ids = new Set<string>()
  walkBlocks(layout, (block) => {
    if (block.id !== wrapper && childrenOf(block).length > 0) ids.add(block.id)
  })
  return ids
}

/** The collapsed set with every container that has children closed. */
export function allCollapsed(layout: Layout): Set<string> {
  const ids = new Set<string>()
  walkBlocks(layout, (block) => {
    if (childrenOf(block).length > 0) ids.add(block.id)
  })
  return ids
}

/** True when two trees hold the same blocks in the same places. Their content may differ. */
export function sameTree(a: readonly Block[], b: readonly Block[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((block, i) => {
    const other = b[i]!
    if (block === other) return true
    if (block.id !== other.id || block.type !== other.type) return false
    const slots = Object.keys(block.slots ?? {})
    return slots.length === Object.keys(other.slots ?? {}).length && slots.every((slot) => sameTree(block.slots![slot] ?? [], other.slots?.[slot] ?? []))
  })
}

/** True when the layout holds a collection list or a repeat: their items read another document. */
export function hasListBlock(layout: Layout): boolean {
  let found = false
  walkBlocks(layout, (block) => {
    if (found) return false
    if (block.type === COLLECTION_LIST_BLOCK || block.type === REPEAT_BLOCK) found = true
  })
  return found
}

const hasBindings = (block: Block) => Object.keys(block.bindings ?? {}).length > 0

/** Every plain path the bindings read (templates and fallback chains have several), and the conditions' fields. */
const pathsOf = (block: Block): string[] => [...Object.values(block.bindings ?? {}).flatMap(bindingPaths), ...visibilityFieldPaths(block.visibility)]

/**
 * Ids of the blocks with a binding or a visibility condition that reads a field its document
 * does not have (or there is no document): the template's, each list item's, or each repeat row's.
 *
 * Without a template target and without lists, no block has a document. Then every block with a
 * binding that reads a path counts, and the field checks (a walk to the root per block) are skipped.
 */
export function brokenBindingIds(
  layout: Layout,
  sources: Record<string, readonly BindingField[]>,
  templateTarget: string | null,
): Set<string> {
  const out = new Set<string>()
  if (templateTarget === null && !hasListBlock(layout)) {
    walkBlocks(layout, (block) => {
      if (hasBindings(block) && pathsOf(block).length > 0) out.add(block.id)
    })
    return out
  }
  walkBlocks(layout, (block) => {
    if (hasBrokenBinding(layout, block, sources, templateTarget)) out.add(block.id)
  })
  return out
}

/** One block's check for `brokenBindingIds`. */
export function hasBrokenBinding(
  layout: Layout,
  block: Block,
  sources: Record<string, readonly BindingField[]>,
  templateTarget: string | null,
): boolean {
  const paths = pathsOf(block)
  if (paths.length === 0) return false
  const fields = scopeSources(layout, block.id, sources, templateTarget)
  if (!fields) return hasBindings(block)
  return paths.some((path) => !findBindingField(fields, path))
}
