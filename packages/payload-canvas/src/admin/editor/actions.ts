'use client'

// Editor actions shared by the toolbar, the overlay, the outline, the inspector, the menus and the
// shortcuts: insert, duplicate, remove, hide, move, copy and paste (blocks and styles).

import { SECTION_REF_BLOCK, sectionDetachOps, sectionRefId } from '../../blocks/builtins/sectionRef'
import { applyComponentValues, componentValuesOf } from '../../core/components'
import {
  createId,
  duplicateOperation,
  findBlock,
  findLocation,
  getBlockDefinition,
  placementError,
  htmlIdsOf,
  slotAcceptsAt,
  slotNames,
  uniquePropValuesAt,
  withoutTakenHtmlIds,
  withUniqueProps,
} from '../../core'
import type { Block, CanvasMeasurement, Layout, Operation, Position, SectionDefinition, SlotDefinition } from '../../core/types'
import { normalizeClasses, parseStyles, setStylesOps, stylesText, type CopiedStyles } from './menu/styleClipboard'
import type { Runtime } from './runtime'
import { countText } from './counts'
import { blockName } from './names'
import { allSelected, moveGroupOps, selectedBlocks, shiftOps, unwrapOps, wrapOps } from './selection'
import { addedSectionText, clipName, deletedText, descendantCount } from './notify'
import { showUndo } from './notifyToast'

/**
 * Where a click-inserted block goes: into the selected container's first slot, else after the
 * selected block, else at the end of the page. Each choice must pass the nesting rules (a form
 * never goes inside a link). `block` is a block type, or a whole block (paste) whose children count too.
 * A container added while a top-level block is selected goes after it: a new section, not a
 * section inside the selected one.
 */
export function insertPosition(runtime: Runtime, block: string | Block): Position {
  const { blocks } = runtime.config
  const type = typeof block === 'string' ? block : block.type
  const { layout, selectedId } = runtime.store.getState()
  const end: Position = { parentId: null, index: layout.blocks.length }
  const selected = selectedId ? findBlock(layout, selectedId) : null
  if (!selected) return end
  const topLevel = layout.blocks.findIndex((b) => b.id === selected.id)
  if (topLevel >= 0 && slotNames(getBlockDefinition(blocks, type)).length > 0) return { parentId: null, index: topLevel + 1 }
  const slot = slotNames(getBlockDefinition(blocks, selected.type))[0]
  if (slot && slotAcceptsAt(blocks, layout, selected.id, slot, block)) {
    return { parentId: selected.id, slot, index: selected.slots?.[slot]?.length ?? 0 }
  }
  const location = findLocation(layout, selected.id)
  if (!location) return end
  if (!slotAcceptsAt(blocks, layout, location.parentId, location.slot, block)) return end
  return { parentId: location.parentId, slot: location.slot, index: location.index + 1 }
}

/** Sections go on the page level: after the selection's top-level block, or at the end. */
export function sectionPosition(runtime: Runtime): Position {
  const { layout, selectedId } = runtime.store.getState()
  const root = selectedId ? ancestors(layout, selectedId)[0] : undefined
  const index = root ? layout.blocks.findIndex((b) => b.id === root.id) + 1 : layout.blocks.length
  return { parentId: null, index }
}

/** The blocks from the root down to `id`, both included. Empty when `id` is not in the layout. */
export function ancestors(layout: Layout, id: string): Block[] {
  const path: Block[] = []
  for (let current: string | null = id; current; ) {
    const block = findBlock(layout, current)
    if (!block) break
    path.unshift(block)
    current = findLocation(layout, current)?.parentId ?? null
  }
  return path
}

/** A deep copy with new ids for the block and everything inside it. */
export function withNewIds(block: Block): Block {
  const copy: Block = { ...structuredClone(block), id: createId() }
  if (block.slots) {
    copy.slots = Object.fromEntries(Object.entries(block.slots).map(([name, list]) => [name, list.map(withNewIds)]))
  }
  return copy
}

/**
 * Adds a new block of `type` where a click puts it (see insertPosition), selects it, asks the
 * inspector to focus its first field, and says where it went, with Undo ("Added Heading in Section").
 */
export function insertNewBlock(runtime: Runtime, type: string): boolean {
  return insertNewBlockAt(runtime, type, insertPosition(runtime, type))
}

/** Adds a new block of `type` at `to`, selects it and asks the inspector to focus its first field. */
export function insertNewBlockAt(runtime: Runtime, type: string, to: Position, template?: SlotDefinition['newBlock']): boolean {
  const created = runtime.createBlock(type, to)
  if (!created) return false
  // A block with placement rules (a form field goes only inside a Form block) says why, in words.
  const refused = placementError(runtime.config.blocks, runtime.store.getState().layout, to.parentId, to.slot ?? 'children', created)
  if (refused) {
    const needs = getBlockDefinition(runtime.config.blocks, type)?.ancestors
    const where = needs?.map((t) => runtime.blockLabel(t)).join(' or ')
    runtime.warn(where ? `${refused}. Select a ${where} first, or drag it into one.` : refused)
    return false
  }
  // A slot's `newBlock` (a carousel's "Slide"): its name, classes and props over the defaults.
  const block: Block = template
    ? {
        ...created,
        ...(template.label ? { label: template.label } : {}),
        ...(template.className ? { className: template.className } : {}),
        ...(template.props ? { props: { ...created.props, ...template.props } } : {}),
      }
    : created
  if (!runtime.store.apply({ type: 'insert', block, to }, { select: block.id, newContent: true })) return false
  runtime.focusRequest.set(block.id)
  const parent = to.parentId ? findBlock(runtime.store.getState().layout, to.parentId) : null
  const label = template?.label ?? runtime.blockLabel(type)
  showUndo(runtime.store, parent ? `Added ${label} in ${nameOf(runtime, parent)}` : `Added ${label}`)
  return true
}

/** The block's name as Layers shows it: its own name, else its type ("Section" for a section Stack). */
function nameOf(runtime: Runtime, block: Block): string {
  // For the Undo messages: a long name ends in "…".
  return clipName(blockName(block, runtime.blockLabel(block.type)))
}

/** Inserts a section's blocks at `to` (see insertBlocks) and says so, with Undo ("Added the Hero section"). */
export function insertSection(runtime: Runtime, blocks: Block[], label: string, to: Position): boolean {
  if (!insertBlocks(runtime, blocks, to)) return false
  showUndo(runtime.store, addedSectionText(label))
  return true
}

/**
 * `to` with its index clamped to the list as it is now (the page may have changed since the
 * position was picked). Null when the parent block is gone.
 */
export function currentPosition(layout: Layout, to: Position): Position | null {
  if (to.parentId === null) return { ...to, index: Math.min(to.index, layout.blocks.length) }
  const parent = findBlock(layout, to.parentId)
  if (!parent) return null
  return { ...to, index: Math.min(to.index, parent.slots?.[to.slot ?? 'children']?.length ?? 0) }
}

/**
 * Inserts copies (new ids) of `blocks` as one undo step and selects the first one. A copy leaves
 * out the HTML ids (`attrs.id`) the page already uses, so a paste or a second section stays valid.
 */
export function insertBlocks(runtime: Runtime, blocks: Block[], to: Position): boolean {
  const fresh = freshCopies(runtime, blocks, to.parentId)
  const first = fresh[0]
  if (!first) return false
  const ops: Operation[] = fresh.map((block, i) => ({ type: 'insert', block, to: { ...to, index: to.index + i } }))
  return runtime.store.apply(ops, { select: first.id })
}

/**
 * Copies with new ids, without the HTML ids the page already uses, and with free unique props in
 * the scope of `parentId` (see `uniqueProps`: inside a form, its own fields).
 */
function freshCopies(runtime: Runtime, blocks: readonly Block[], parentId: string | null): Block[] {
  const { layout } = runtime.store.getState()
  const taken = htmlIdsOf(layout.blocks)
  const values = uniquePropValuesAt(layout, parentId, runtime.config.blocks)
  return blocks.map((block) => {
    const copy = withUniqueProps(withoutTakenHtmlIds(withNewIds(block), taken), runtime.config.blocks, values)
    htmlIdsOf([copy], taken)
    return copy
  })
}

/**
 * The blocks a saved section inserts as plain blocks: a component's own content, without its
 * property bindings (they mean nothing outside a copy).
 */
export function plainSectionBlocks(runtime: Runtime, blocks: readonly Block[]): Block[] {
  return applyComponentValues(blocks, {}, runtime.config.blocks)
}

/** A new copy of a saved section that stays in sync (a `sectionRef` block), or null for built-in sections. */
export function componentCopy(section: SectionDefinition): Block | null {
  if (section.savedId === undefined) return null
  return { id: createId(), type: SECTION_REF_BLOCK, props: { section: section.savedId } }
}

/**
 * "Detach section": replaces a live saved section (`sectionRef`) with a copy of its blocks, as one
 * undo step. A component's copy keeps its own values in the blocks. Later changes to the saved
 * section no longer reach this page.
 */
export async function detachSection(runtime: Runtime, id: string): Promise<void> {
  const ref = findBlock(runtime.store.getState().layout, id)
  const sectionId = ref ? sectionRefId(ref.props?.section) : null
  if (sectionId === null) return
  const section = await runtime.sections.find(sectionId)
  if (!section) {
    runtime.notify('This saved section cannot be loaded. It may be deleted.')
    return
  }
  const copies = freshCopies(runtime, applyComponentValues(section.blocks, componentValuesOf(ref?.props), runtime.config.blocks), findLocation(runtime.store.getState().layout, id)?.parentId ?? null)
  const ops = sectionDetachOps(runtime.store.getState().layout, id, copies)
  if (ops && runtime.store.apply(ops, { select: copies[0]!.id })) runtime.notify(`Detached "${section.label}": this page now has its own copy`)
  else runtime.notify("The section's blocks cannot go here.")
}

export function duplicateBlock(runtime: Runtime, id: string) {
  // One insert of a ready copy (one undo step): its blocks get free values for their unique props
  // (form field names) in its scope, also inside a Stack or Grid of form fields.
  const newId = createId()
  const { layout } = runtime.store.getState()
  const block = findBlock(layout, id)
  const op = duplicateOperation(layout, id, newId, runtime.config.blocks)
  if (block && op && runtime.store.apply(op, { select: newId })) showUndo(runtime.store, `Duplicated ${nameOf(runtime, block)}`)
}

/** Deletes the block and everything inside it, and says so with Undo ("Deleted Hero and 23 blocks inside it"). */
export function removeBlock(runtime: Runtime, id: string) {
  const { selectedId, layout } = runtime.store.getState()
  const block = findBlock(layout, id)
  if (!block) return
  // Keep a useful selection: the parent of the removed block, if the removed block was selected.
  const parentId = findLocation(layout, id)?.parentId ?? null
  if (!runtime.store.apply({ type: 'remove', id }, { select: selectedId === id ? parentId : undefined })) return
  showUndo(runtime.store, deletedText(nameOf(runtime, block), descendantCount(block)))
}

// ---------------------------------------------------------------------------
// Several selected blocks: each action is one undo step
// ---------------------------------------------------------------------------

/** The blocks the editor's actions work on: every selected block, without the ones inside another selected block. */
export function selectionOf(runtime: Runtime): Block[] {
  const state = runtime.store.getState()
  return selectedBlocks(state.layout, allSelected(state))
}

/** "3 blocks", or the block's name when there is one. */
function selectionName(runtime: Runtime, blocks: readonly Block[]): string {
  return blocks.length === 1 ? nameOf(runtime, blocks[0]!) : countText(blocks.length, { one: 'block', many: 'blocks' })
}

/** Deletes every selected block. */
export function removeSelection(runtime: Runtime) {
  const blocks = selectionOf(runtime)
  if (blocks.length < 2) {
    if (blocks[0]) removeBlock(runtime, blocks[0].id)
    return
  }
  const { layout } = runtime.store.getState()
  const parents = new Set(blocks.map((b) => findLocation(layout, b.id)?.parentId ?? null))
  // Their common parent stays selected, as after deleting one block.
  const select = parents.size === 1 ? [...parents][0]! : null
  if (!runtime.store.apply(blocks.map((b) => ({ type: 'remove', id: b.id })), { select })) return
  showUndo(runtime.store, `Deleted ${selectionName(runtime, blocks)}`)
}

/** Copies every selected block. The copies go after the last selected block of their list and become the selection. */
export function duplicateSelection(runtime: Runtime) {
  const blocks = selectionOf(runtime)
  if (blocks.length < 2) {
    if (blocks[0]) duplicateBlock(runtime, blocks[0].id)
    return
  }
  const { layout } = runtime.store.getState()
  const lists = new Map<string, { to: Position; blocks: Block[] }>()
  for (const block of blocks) {
    const at = findLocation(layout, block.id)
    if (!at) continue
    const key = `${at.parentId ?? ''}/${at.slot}`
    const list = lists.get(key)
    lists.set(key, { to: { parentId: at.parentId, slot: at.slot, index: at.index + 1 }, blocks: [...(list?.blocks ?? []), block] })
  }
  const copies: Block[] = []
  const ops: Operation[] = [...lists.values()].flatMap(({ to, blocks: originals }) =>
    freshCopies(runtime, originals, to.parentId).map((block, i): Operation => {
      copies.push(block)
      return { type: 'insert', block, to: { ...to, index: to.index + i } }
    }),
  )
  if (runtime.store.apply(ops, { select: copies.map((b) => b.id) })) showUndo(runtime.store, `Duplicated ${selectionName(runtime, blocks)}`)
}

/** Moves every selected block one place in its list. */
export function moveSelectionBy(runtime: Runtime, delta: -1 | 1) {
  const blocks = selectionOf(runtime)
  const ops = shiftOps(runtime.store.getState().layout, blocks.map((b) => b.id), delta)
  if (ops.length > 0) runtime.store.apply(ops)
}

/** Hides every selected block on the site, or shows them all again when all are hidden. */
export function toggleSelectionHidden(runtime: Runtime) {
  const blocks = selectionOf(runtime)
  if (blocks.length < 2 || !storesBuilderData(runtime)) {
    if (blocks[0]) toggleHidden(runtime, blocks[0].id)
    return
  }
  const hidden = !blocks.every((b) => b.hidden)
  runtime.store.apply(blocks.filter((b) => Boolean(b.hidden) !== hidden).map((b) => ({ type: 'update', id: b.id, hidden })))
}

/**
 * A drop of a dragged block: with several blocks selected and one of them dragged, all of them
 * move as a group. False when the edit is refused.
 */
export function dropBlock(runtime: Runtime, id: string, to: Position): boolean {
  const state = runtime.store.getState()
  const blocks = selectionOf(runtime)
  if (blocks.length < 2 || !blocks.some((b) => b.id === id)) return runtime.store.apply({ type: 'move', id, to }, { select: id })
  const moved = moveGroupOps(state.layout, runtime.config.blocks, blocks.map((b) => b.id), id, to)
  if (!moved.ok) {
    runtime.warn(`Not moved: ${moved.error}.`)
    return false
  }
  return runtime.store.apply(moved.ops)
}

/** The block type "Group" wraps blocks in: the first container of plain boxes the site has. */
function groupType(runtime: Runtime): { type: string; slot: string } | null {
  const def = getBlockDefinition(runtime.config.blocks, 'stack')
  const slot = slotNames(def)[0]
  return def && slot ? { type: def.type, slot } : null
}

/** True when the page can hold a Stack around the selected blocks. */
export const canGroup = (runtime: Runtime): boolean => storesBuilderData(runtime) && groupType(runtime) !== null

/** Puts the selected blocks in a new Stack, in the place of the first one. */
export function groupSelection(runtime: Runtime) {
  const blocks = selectionOf(runtime)
  const group = canGroup(runtime) ? groupType(runtime) : null
  if (!group || blocks.length === 0) return
  const { layout } = runtime.store.getState()
  const wrapper = runtime.createBlock(group.type, { parentId: findLocation(layout, blocks[0]!.id)?.parentId ?? null })
  if (!wrapper) return
  const wrapped = wrapOps(layout, runtime.config.blocks, blocks.map((b) => b.id), wrapper, group.slot)
  if (!wrapped.ok) {
    runtime.warn(`Not grouped: ${wrapped.error}.`)
    return
  }
  if (runtime.store.apply(wrapped.ops, { select: wrapper.id })) showUndo(runtime.store, `Grouped ${selectionName(runtime, blocks)}`)
}

/** Removes a container and keeps the blocks in it. */
export function ungroupBlock(runtime: Runtime, id: string) {
  const { layout } = runtime.store.getState()
  const block = findBlock(layout, id)
  if (!block) return
  const children = Object.values(block.slots ?? {}).flatMap((list) => list.map((b) => b.id))
  const result = unwrapOps(layout, runtime.config.blocks, id)
  if (!result.ok) {
    runtime.warn(`Not ungrouped: ${result.error}.`)
    return
  }
  if (runtime.store.apply(result.ops, { select: children })) showUndo(runtime.store, `Ungrouped ${nameOf(runtime, block)}`)
}

export function toggleHidden(runtime: Runtime, id: string) {
  // A Payload blocks field has no "hidden" for a block: the change would not survive a reload.
  if (!storesBuilderData(runtime)) {
    runtime.notify('Blocks of this page cannot be hidden: its blocks field has no place for it.')
    return
  }
  const block = findBlock(runtime.store.getState().layout, id)
  if (block) runtime.store.apply({ type: 'update', id, hidden: !block.hidden })
}

/**
 * True when the layout field stores the builder's own block data (Tailwind classes, animations,
 * bindings, hidden blocks). False for a Payload blocks field: its blocks hold their fields only.
 */
export function storesBuilderData(runtime: Pick<Runtime, 'config'>): boolean {
  return runtime.config.storage !== 'payload-blocks'
}

/**
 * True when blocks of `type` keep Tailwind classes here: always in the builder's JSON layout; in a
 * Payload blocks field only when the block has a class key (a form field's `cssClass`).
 */
export function storesClasses(runtime: Pick<Runtime, 'config'>, type: string): boolean {
  return storesBuilderData(runtime) || Boolean(getBlockDefinition(runtime.config.blocks, type)?.payload?.classKeys?.className)
}

/** Gives a block its own name in the outline and the breadcrumbs. An empty name removes it. */
export function renameBlock(runtime: Runtime, id: string, label: string) {
  const block = findBlock(runtime.store.getState().layout, id)
  const next = label.trim().slice(0, 80)
  if (!block || next === (block.label ?? '')) return
  runtime.store.apply({ type: 'update', id, label: next || null })
}

/** How many blocks are in the list `slot` of `parentId` (the page itself when `parentId` is null). */
export function siblingCount(layout: Layout, parentId: string | null, slot: string): number {
  if (parentId === null) return layout.blocks.length
  return findBlock(layout, parentId)?.slots?.[slot]?.length ?? 0
}

/** True when the block's siblings sit side by side (a row), so "move" means left and right. */
export function inRow(layout: Layout, measurement: CanvasMeasurement | null, id: string): boolean {
  const location = findLocation(layout, id)
  if (!location || !measurement) return false
  const list = location.parentId === null ? layout.blocks : (findBlock(layout, location.parentId)?.slots?.[location.slot] ?? [])
  const neighbor = list[location.index + 1] ?? list[location.index - 1]
  const rectOf = (blockId: string | undefined) => measurement.blocks.find((b) => b.id === blockId)?.rect
  const a = rectOf(id)
  const b = rectOf(neighbor?.id)
  if (!a || !b) return false
  return Math.abs(a.y - b.y) < Math.min(a.height, b.height) / 2 && Math.abs(a.x - b.x) > 1
}

export function moveBy(runtime: Runtime, id: string, delta: number) {
  const location = findLocation(runtime.store.getState().layout, id)
  if (!location) return
  runtime.store.apply({
    type: 'move',
    id,
    to: { parentId: location.parentId, slot: location.slot, index: location.index + delta },
  })
}

// ---------------------------------------------------------------------------
// Clipboard
// ---------------------------------------------------------------------------

/** Marks clipboard text as builder blocks. Pasted text without it is ignored. */
const CLIPBOARD_MARKER = 'payload-builder/blocks@1'
/** Same-origin copy of the last copied blocks. Paste falls back to it when the system clipboard is not readable. */
const STORAGE_KEY = 'payload-builder:clipboard'

type ClipboardPayload = { marker: typeof CLIPBOARD_MARKER; blocks: Block[] }

function isBlock(value: unknown): value is Block {
  if (!value || typeof value !== 'object') return false
  const { id, type } = value as Partial<Block>
  return typeof id === 'string' && typeof type === 'string'
}

export function parseClipboard(text: string | null | undefined): Block[] | null {
  if (!text || !text.includes(CLIPBOARD_MARKER)) return null
  try {
    const data = JSON.parse(text) as Partial<ClipboardPayload>
    if (data.marker !== CLIPBOARD_MARKER || !Array.isArray(data.blocks) || !data.blocks.every(isBlock)) return null
    return data.blocks.length > 0 ? data.blocks : null
  } catch {
    return null
  }
}

function clipboardText(blocks: Block[]): string {
  const payload: ClipboardPayload = { marker: CLIPBOARD_MARKER, blocks }
  return JSON.stringify(payload)
}

export function rememberClipboard(text: string) {
  try {
    localStorage.setItem(STORAGE_KEY, text)
  } catch {
    // Storage full or blocked: the system clipboard still has the text.
  }
}

export function storedClipboard(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/** Copies the block to the system clipboard (into `data` when given) and to local storage. */
export function copyBlock(runtime: Runtime, id: string, data?: DataTransfer | null): boolean {
  const block = findBlock(runtime.store.getState().layout, id)
  return block ? copyBlocks(runtime, [block], data) : false
}

function copyBlocks(runtime: Runtime, blocks: Block[], data?: DataTransfer | null): boolean {
  if (blocks.length === 0) return false
  const text = clipboardText(blocks)
  rememberClipboard(text)
  if (data) data.setData('text/plain', text)
  else void navigator.clipboard?.writeText(text).catch(() => undefined)
  runtime.notify(`Copied ${blocks.length === 1 ? runtime.blockLabel(blocks[0]!.type) : countText(blocks.length, { one: 'block', many: 'blocks' })}`)
  return true
}

/** Copies every selected block. See `copyBlock`. */
export function copySelection(runtime: Runtime, data?: DataTransfer | null): boolean {
  return copyBlocks(runtime, selectionOf(runtime), data)
}

/** Pastes the blocks in the clipboard copy in local storage, or says there is nothing to paste. */
export function pasteStoredBlocks(runtime: Runtime): boolean {
  const blocks = parseClipboard(storedClipboard())
  if (blocks) return pasteBlocks(runtime, blocks)
  runtime.notify('Nothing to paste. Copy a block first.')
  return false
}

/**
 * Pastes blocks (new ids) into the selected container, or after the selected block, or at the end
 * of the page. Works across pages: the clipboard text carries the whole block tree.
 */
export function pasteBlocks(runtime: Runtime, blocks: Block[]): boolean {
  const first = blocks[0]
  if (!first) return false
  const done = insertBlocks(runtime, blocks, insertPosition(runtime, first))
  if (done) showUndo(runtime.store, blocks.length === 1 ? `Pasted ${nameOf(runtime, first)}` : `Pasted ${countText(blocks.length, { one: 'block', many: 'blocks' })}`)
  return done
}

// ---------------------------------------------------------------------------
// Styles clipboard: a block's classes, with every breakpoint and state, and its animations
// ---------------------------------------------------------------------------

const STYLES_KEY = 'payload-builder:styles'
/** Used when local storage is blocked. */
let stylesFallback: string | null = null

/** The copied styles, or null when no styles were copied. */
export function storedStyles(): CopiedStyles | null {
  try {
    return parseStyles(localStorage.getItem(STYLES_KEY)) ?? parseStyles(stylesFallback)
  } catch {
    return parseStyles(stylesFallback)
  }
}

/** Copies the block's classes (all breakpoints and states) and animations. Other tabs and pages can paste them. */
export function copyStyles(runtime: Runtime, id: string): boolean {
  if (!storesBuilderData(runtime)) {
    runtime.notify('Blocks of this page have no styles: their blocks field has no place for them.')
    return false
  }
  const block = findBlock(runtime.store.getState().layout, id)
  if (!block) return false
  const text = stylesText(block.className, block.motion)
  stylesFallback = text
  try {
    localStorage.setItem(STYLES_KEY, text)
  } catch {
    // Storage full or blocked: the copy in memory still works on this page.
  }
  const count = normalizeClasses(block.className).split(' ').filter(Boolean).length
  const classes = `${count} ${count === 1 ? 'class' : 'classes'}`
  if (count === 0 && !block.motion) runtime.notify('Copied styles: this block has none')
  else if (!block.motion) runtime.notify(`Copied styles (${classes})`)
  else runtime.notify(count === 0 ? 'Copied styles (animations)' : `Copied styles (${classes} and animations)`)
  return true
}

/** Gives the blocks the copied classes and animations, in place of their own. One undo step. */
export function pasteStyles(runtime: Runtime, ids: readonly string[]): boolean {
  const styles = storedStyles()
  if (styles === null) {
    runtime.notify('Nothing to paste. Copy the styles of a block first.')
    return false
  }
  return applyStyles(runtime, ids, styles, 'Styles pasted')
}

/** Removes every class of the blocks. Animations stay. One undo step. */
export function resetStyles(runtime: Runtime, ids: readonly string[]): boolean {
  return applyStyles(runtime, ids, { className: '' }, 'Styles reset')
}

function applyStyles(runtime: Runtime, ids: readonly string[], styles: CopiedStyles, notice: string): boolean {
  // A Payload blocks field stores no classes or animations: the change would not be saved.
  if (!storesBuilderData(runtime)) {
    runtime.notify('Blocks of this page have no styles: their blocks field has no place for them.')
    return false
  }
  const ops = setStylesOps(runtime.store.getState().layout, runtime.config.blocks, ids, styles)
  if (ops.length === 0) {
    runtime.notify('The styles are the same already.')
    return false
  }
  if (!runtime.store.apply(ops)) return false
  runtime.notify(notice)
  return true
}
