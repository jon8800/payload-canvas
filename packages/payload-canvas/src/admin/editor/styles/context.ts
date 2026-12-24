'use client'

import { createContext, use } from 'react'

import { findBlock, getBlockDefinition, partClassNameOf, setStyleValue, type Breakpoint, type StyleTokens, type Variant } from '../../../core'
import type { Block, Operation } from '../../../core/types'
import { storesClasses } from '../actions'
import { allSelected, isMulti, sameClassChange } from '../selection'
import type { BuilderClass } from '../../../classes/shared'
import type { ClassesController } from '../classes/controller'
import type { ValueStore } from '../valueStore'
import type { Runtime } from '../runtime'
import { variantKey, type StyleReader } from './model'

/** What the Styles panel edits: a block's `className`, or with `part`, that part's `partClassName` (`blockParts`). */
export type StyleTarget = { blockId: string; part?: string | null }

export type StylesContextValue = {
  blockId: string
  /** The part (a styled slot or a `parts` entry) whose classes the panel edits. Null: the block's `className`. */
  part: string | null
  /** The block type: it picks the style groups that open by default. */
  blockType: string
  /**
   * The editable class the panel edits instead of the block (its `styles`), or null. Every
   * control then reads and writes the class: every block that uses it changes.
   */
  editingClass: BuilderClass | null
  /** The classes the panel edits: the block's (or part's), or the edited class's `styles`. */
  className: string
  variant: Variant
  tokens: StyleTokens
  read: StyleReader
  /**
   * Reads values at the breakpoint the canvas shows, when that breakpoint is larger than the one
   * being edited. Null otherwise. A value from a breakpoint above the edited one overrides the edit.
   */
  canvasRead: StyleReader | null
  /** The breakpoint the canvas shows. */
  canvasBreakpoint: Breakpoint
  /** Sets (or with `null` clears) one property at the current variant. */
  set: (property: string, value: string | null, options?: { negative?: boolean }) => void
  /**
   * Changes several classes in one step (one undo step): `change` gets the latest classes and
   * returns the new ones. `key` names the edit, so quick repeats merge into one undo step.
   */
  update: (key: string, change: (className: string) => string) => void
  /** Last refused value ("lg" is not a text color), shown under the variant bar. */
  error: ValueStore<string | null>
}

export const StylesContext = createContext<StylesContextValue | null>(null)

export function useStyles(): StylesContextValue {
  const value = use(StylesContext)
  if (!value) throw new Error('useStyles must be used inside the Styles panel')
  return value
}

/**
 * Reads the latest classes from the store, so two edits in one frame never overwrite each other.
 * A part without classes of its own starts from the classes it inherits (a field's label from its form's).
 */
function currentClassName(runtime: Runtime, { blockId, part }: StyleTarget): string {
  const { layout } = runtime.store.getState()
  if (part) return partClassNameOf(layout, blockId, part, runtime.config.blocks)
  return findBlock(layout, blockId)?.className ?? ''
}

export function writeClassName(runtime: Runtime, target: StyleTarget, next: string, mergeKey?: string) {
  // One space between classes: double spaces from typing never reach the stored value.
  const normalized = next.trim().replace(/\s+/g, ' ')
  if (normalized === currentClassName(runtime, target)) return
  const change = sameClassChange(currentClassName(runtime, target), normalized)
  applyClassNames(runtime, target, normalized, change, mergeKey)
}

/**
 * Stores the target's new classes, and with several blocks selected, `change` on each of the
 * others: a style set in the panel goes to the whole selection, and their other classes stay.
 */
function applyClassNames(runtime: Runtime, target: StyleTarget, next: string, change: (className: string) => string, mergeKey?: string) {
  const ops = [classNameOp(target, next)]
  const state = runtime.store.getState()
  const selected = allSelected(state)
  if (selected.length > 1 && selected.includes(target.blockId)) {
    const type = findBlock(state.layout, target.blockId)?.type
    for (const id of selected) {
      if (id === target.blockId) continue
      const block = findBlock(state.layout, id)
      if (!block || !storesClasses(runtime, block.type) || !takesClasses(runtime, block.type)) continue
      // An inner part (a card's title) exists on blocks of the same type only.
      if (target.part && block.type !== type) continue
      const other = { blockId: id, part: target.part }
      const before = currentClassName(runtime, other)
      const after = change(before).trim().replace(/\s+/g, ' ')
      if (after !== before) ops.push(classNameOp(other, after))
    }
  }
  runtime.store.apply(ops, { mergeKey })
}

/** The classes of a block the Styles panel can change, as a list of one. Null for a block without styles. */
export const stylableClasses = (runtime: Runtime, block: Block | null): string[] | null =>
  block && storesClasses(runtime, block.type) && takesClasses(runtime, block.type) ? [block.className ?? ''] : null

const takesClasses = (runtime: Runtime, type: string) => getBlockDefinition(runtime.config.blocks, type)?.styles !== false

const classNameOp = ({ blockId, part }: StyleTarget, className: string): Operation =>
  part
    ? { type: 'update', id: blockId, partClassName: { [part]: className || null } }
    : { type: 'update', id: blockId, className: className || null }

/** Applies `change` to the latest classes of the block or part, as one undo step per `mergeKey`. */
export function updateClassName(runtime: Runtime, target: StyleTarget, change: (className: string) => string, mergeKey: string) {
  const next = change(currentClassName(runtime, target)).trim().replace(/\s+/g, ' ')
  if (next !== currentClassName(runtime, target)) applyClassNames(runtime, target, next, change, mergeKey)
}

/** Applies `change` to an editable class's styles, like `updateClassName` does for a block. */
export function updateClassStyles(classes: ClassesController, id: string | number, change: (className: string) => string, mergeKey: string) {
  const before = classes.byId(id)?.styles ?? ''
  const next = change(before)
  if (next !== before) classes.edit(id, 'styles', next || null, mergeKey)
}

/** Returns an error message when the class model refuses the value. */
export function writeStyle(
  runtime: Runtime,
  target: StyleTarget,
  variant: Variant,
  tokens: StyleTokens,
  property: string,
  value: string | null,
  options?: { negative?: boolean },
): string | null {
  const before = currentClassName(runtime, target)
  const change = (className: string) => setStyleValue(className, property, variant, value, { ...options, tokens })
  let next: string
  try {
    next = change(before)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  // With several blocks selected, another one may still miss the value.
  if (next === before && !isMulti(runtime.store.getState())) return null
  // Edits to one property at one variant within a second become one undo step (sliders, typing).
  applyClassNames(runtime, target, next, change, `style:${target.blockId}:${target.part ?? ''}:${property}:${variantKey(variant)}`)
  return null
}

/**
 * Sets one property of an editable class's styles at a variant, like `writeStyle` does for a
 * block. Returns an error message when the class model refuses the value.
 */
export function writeClassStyle(
  classes: ClassesController,
  id: string | number,
  variant: Variant,
  tokens: StyleTokens,
  property: string,
  value: string | null,
  options?: { negative?: boolean },
): string | null {
  const before = classes.byId(id)?.styles ?? ''
  let next: string
  try {
    next = setStyleValue(before, property, variant, value, { ...options, tokens })
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  if (next === before) return null
  classes.edit(id, 'styles', next || null, `class:${id}:${property}:${variantKey(variant)}`)
  return null
}
