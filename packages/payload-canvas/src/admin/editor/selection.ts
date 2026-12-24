// Several selected blocks: which ones, in page order, and the operations that act on all of them.
// Pure: no React, no store. `selectedId` is the block the inspector shows; `alsoSelected` holds
// the others (store.ts).

import { applyOperation, findBlock, findLocation, isSelfOrDescendant, placementError, walkBlocks } from '../../core'
import type { Block, BlockDefinition, Layout, Operation, Position } from '../../core/types'

export type Selection = { selectedId: string | null; alsoSelected: readonly string[] }

/** Every selected id, the shown one last. */
export function allSelected({ selectedId, alsoSelected }: Selection): string[] {
  return selectedId === null ? [] : [...alsoSelected, selectedId]
}

/** True when more than one block is selected. */
export const isMulti = ({ selectedId, alsoSelected }: Selection): boolean => selectedId !== null && alsoSelected.length > 0

/**
 * The selected blocks an action works on, in page order. A block inside another selected block is
 * left out: moving, copying or deleting the outer block takes it along.
 */
export function selectedBlocks(layout: Layout, ids: readonly string[]): Block[] {
  if (ids.length === 0) return []
  if (ids.length === 1) {
    const block = findBlock(layout, ids[0]!)
    return block ? [block] : []
  }
  const wanted = new Set(ids)
  const out: Block[] = []
  walkBlocks(layout, (block) => {
    if (wanted.has(block.id) && !out.some((outer) => isSelfOrDescendant(layout, outer.id, block.id))) out.push(block)
  })
  return out
}

/** The ids from `anchor` to `target` in a list of rows, both included. `target` alone when the anchor is not in the list. */
export function rangeIds(rows: readonly string[], anchor: string | null, target: string): string[] {
  const from = anchor === null ? -1 : rows.indexOf(anchor)
  const to = rows.indexOf(target)
  if (from < 0 || to < 0) return [target]
  const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1)
  // The anchor comes first and the target last, so the target is the block the inspector shows.
  return from <= to ? range : range.toReversed()
}

/**
 * The block a click with Shift adds: `hit`, or the block around it that sits next to the selected
 * one. With a card selected, a click on the text of another card adds that card.
 */
export function blockToAdd(layout: Layout, selectedId: string | null, hit: string): string {
  if (selectedId === null) return hit
  const siblings = new Set(siblingIds(layout, selectedId))
  for (let id: string | null = hit; id !== null; id = findLocation(layout, id)?.parentId ?? null) if (siblings.has(id)) return id
  return hit
}

/** The ids of the list `id` is in: its siblings and itself. */
export function siblingIds(layout: Layout, id: string): string[] {
  const location = findLocation(layout, id)
  if (!location) return []
  return listOf(layout, location.parentId, location.slot).map((b) => b.id)
}

function listOf(layout: Layout, parentId: string | null, slot: string | undefined): readonly Block[] {
  if (parentId === null) return layout.blocks
  return findBlock(layout, parentId)?.slots?.[slot ?? 'children'] ?? []
}

type Ops = { ok: true; ops: Operation[] } | { ok: false; error: string }

/**
 * Moves `ids` (page order) as one group: `leadId` goes to `to` (a position for it alone, as a drop
 * gives it), the ones before it end up before it and the others after it.
 */
export function moveGroupOps(layout: Layout, blocks: readonly BlockDefinition[], ids: readonly string[], leadId: string, to: Position): Ops {
  if (ids.some((id) => isSelfOrDescendant(layout, id, to.parentId))) return { ok: false, error: 'A block cannot move into itself' }
  const ops: Operation[] = []
  let current = layout
  const run = (op: Operation): string | null => {
    const result = applyOperation(current, op)
    if (!result.ok) return result.error
    current = result.layout
    ops.push(op)
    return null
  }
  /** Asked on the list as it is by then: each block takes a place of a slot with a limit. */
  const move = (id: string, position: Position): string | null => {
    const block = findBlock(current, id)
    const refused = block ? placementError(blocks, current, position.parentId, position.slot ?? 'children', block) : null
    return refused ?? run({ type: 'move', id, to: position })
  }
  const failed = move(leadId, to)
  if (failed) return { ok: false, error: failed }
  const lead = ids.indexOf(leadId)
  /** Puts `id` next to `other`, which is in its final list already. */
  const place = (id: string, other: string, side: 'before' | 'after'): string | null => {
    const anchor = findLocation(current, other)!
    const own = findLocation(current, id)!
    const sameList = own.parentId === anchor.parentId && (own.slot ?? 'children') === (anchor.slot ?? 'children')
    // A final index counts the list without the block: it leaves a gap before a later anchor.
    const base = sameList && own.index < anchor.index ? anchor.index - 1 : anchor.index
    const index = side === 'before' ? base : base + 1
    if (sameList && own.index === index) return null
    return move(id, { parentId: anchor.parentId, slot: anchor.slot, index })
  }
  for (let i = lead - 1; i >= 0; i--) {
    const error = place(ids[i]!, ids[i + 1]!, 'before')
    if (error) return { ok: false, error }
  }
  for (let i = lead + 1; i < ids.length; i++) {
    const error = place(ids[i]!, ids[i - 1]!, 'after')
    if (error) return { ok: false, error }
  }
  return { ok: true, ops }
}

/**
 * Moves every block one place up (-1) or down (1) in its own list. Neighbours that are selected
 * move together: a group at the edge stays, and no selected block jumps over another.
 */
export function shiftOps(layout: Layout, ids: readonly string[], delta: -1 | 1): Operation[] {
  const ops: Operation[] = []
  let current = layout
  const selected = new Set(ids)
  for (const id of delta < 0 ? ids : ids.toReversed()) {
    const location = findLocation(current, id)
    if (!location) continue
    const list = listOf(current, location.parentId, location.slot)
    const neighbour = list[location.index + delta]
    if (!neighbour || selected.has(neighbour.id)) continue
    const op: Operation = { type: 'move', id, to: { parentId: location.parentId, slot: location.slot, index: location.index + delta } }
    const result = applyOperation(current, op)
    if (!result.ok) continue
    current = result.layout
    ops.push(op)
  }
  return ops
}

/** Puts `ids` (page order) into `wrapper`, an empty container that takes the first one's place. */
export function wrapOps(layout: Layout, blocks: readonly BlockDefinition[], ids: readonly string[], wrapper: Block, slot: string): Ops {
  const first = ids[0] ? findLocation(layout, ids[0]) : null
  if (!first) return { ok: false, error: 'Nothing is selected' }
  const to: Position = { parentId: first.parentId, slot: first.slot, index: first.index }
  const refused = placementError(blocks, layout, to.parentId, to.slot ?? 'children', wrapper)
  if (refused) return { ok: false, error: refused }
  const inserted = applyOperation(layout, { type: 'insert', block: wrapper, to })
  if (!inserted.ok) return { ok: false, error: inserted.error }
  const ops: Operation[] = [{ type: 'insert', block: wrapper, to }]
  for (const [index, id] of ids.entries()) {
    const block = findBlock(layout, id)
    const error = block ? placementError(blocks, inserted.layout, wrapper.id, slot, block) : null
    if (error) return { ok: false, error }
    ops.push({ type: 'move', id, to: { parentId: wrapper.id, slot, index } })
  }
  return { ok: true, ops }
}

/** Replaces a container with the blocks in it. The container's own styles go with it. */
export function unwrapOps(layout: Layout, blocks: readonly BlockDefinition[], id: string): Ops {
  const block = findBlock(layout, id)
  const location = findLocation(layout, id)
  const children = Object.values(block?.slots ?? {}).flat()
  if (!block || !location || children.length === 0) return { ok: false, error: 'There are no blocks inside to keep' }
  const ops: Operation[] = []
  // The page without the container: its place is free for one of its blocks.
  const without = applyOperation(layout, { type: 'remove', id })
  if (!without.ok) return { ok: false, error: without.error }
  let trial = without.layout
  for (const [i, child] of children.entries()) {
    const refused = placementError(blocks, trial, location.parentId, location.slot, child)
    if (refused) return { ok: false, error: refused }
    const placed = applyOperation(trial, { type: 'insert', block: child, to: { parentId: location.parentId, slot: location.slot, index: location.index + i } })
    if (!placed.ok) return { ok: false, error: placed.error }
    trial = placed.layout
    ops.push({ type: 'move', id: child.id, to: { parentId: location.parentId, slot: location.slot, index: location.index + 1 + i } })
  }
  ops.push({ type: 'remove', id })
  return { ok: true, ops }
}

const split = (value: string) => value.split(/\s+/).filter(Boolean)

/** A class change made on one block (from `before` to `after`), made on another block's classes. */
export function sameClassChange(before: string, after: string): (className: string) => string {
  const [old, next] = [split(before), split(after)]
  const removed = new Set(old.filter((c) => !next.includes(c)))
  const added = next.filter((c) => !old.includes(c))
  return (className) => {
    const kept = split(className).filter((c) => !removed.has(c))
    return [...kept, ...added.filter((c) => !kept.includes(c))].join(' ')
  }
}
