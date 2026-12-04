// Saved forms edited on a page ("Edit fields here"), in the editor. Pure.

import { findBlock, findLocation } from '../../core/tree'
import type { Layout } from '../../core/types'
import { FORM_BLOCK, formEditOf, formIdOf, isSavedFormEdit } from '../../forms/pageForms'

/** True when the block is a saved Form block that holds an edit of its form, or sits inside one. */
export function inSharedForm(layout: Layout, blockId: string | null | undefined): boolean {
  for (let id = blockId ?? null; id; id = findLocation(layout, id)?.parentId ?? null) {
    const block = findBlock(layout, id)
    if (block?.type === FORM_BLOCK) return isSavedFormEdit(block)
  }
  return false
}

/** The ids of the forms that saved Form blocks of the layout hold an edit of. */
export function editedFormIds(layout: Layout): Set<string> {
  const out = new Set<string>()
  const visit = (blocks: Layout['blocks']) => {
    for (const block of blocks) {
      if (block.type === FORM_BLOCK && isSavedFormEdit(block)) {
        const id = formIdOf(block.props?.form) ?? formEditOf(block.props)?.form
        if (id !== null && id !== undefined) out.add(String(id))
      }
      for (const children of Object.values(block.slots ?? {})) visit(children)
    }
  }
  visit(layout.blocks)
  return out
}
