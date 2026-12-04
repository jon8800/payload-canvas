// "Edit fields here": a saved form edited on the page that shows it. The Form block (mode "saved")
// gets a copy of the form's fields (its children) and settings (its props) in the page's draft.
// The page's publish writes the copy to the form and clears it, so the published page stores only
// `mode: 'saved', form: <id>`, and the form stays the one source for every page that shows it.
// Pure: no Payload runtime.

import type { Field } from 'payload'

import type { Block, Layout } from '../core/types'
import { FORM_BLOCK, FORM_EDIT_PROP, FORM_SLOT, formEditOf, formIdOf, isSavedFormEdit, type FormEdit } from './pageForms'
import { formBlockFromDoc, formDataFromBlock, formDataHash } from './pageSync'

/** The props of a Form block that are not settings of the form. */
const OWN_PROPS = new Set(['mode', 'form', FORM_EDIT_PROP])

/** The content "Edit fields here" puts in a Form block: the settings as props, the fields and a Submit button, and the edit. */
export type SavedFormEditContent = { props: Record<string, unknown>; children: Block[]; edit: FormEdit }

/**
 * The copy of a saved form for "Edit fields here". `fields`: the forms collection's fields (virtual
 * values stay out). `settings`: its setting names (`formSettingNames`). The hash is the one the
 * publish computes for the same form (`savedFormEditHash`).
 */
export function savedFormEditContent(doc: Record<string, unknown>, fields: readonly Field[], settings: readonly string[]): SavedFormEditContent | null {
  const id = formIdOf(doc)
  if (id === null) return null
  const { props: built, children } = formBlockFromDoc(doc, fields, settings)
  const props = Object.fromEntries(Object.entries(built).filter(([key]) => !OWN_PROPS.has(key)))
  const block: Block = { id: 'edit', type: FORM_BLOCK, props: { ...props, mode: 'saved', form: id }, slots: { [FORM_SLOT]: children } }
  return { props, children, edit: { form: id, hash: savedFormEditHash(block, settings) } }
}

/** The form data an edited Form block writes (`formDataFromBlock`); the title falls back to the form's own. */
export function savedFormEditData(block: Block, settings: readonly string[], title = ''): Record<string, unknown> {
  return formDataFromBlock(block, { settings, fallbackTitle: title })
}

/** The hash of the form data of an edited Form block, or of a copy made from the form. */
export function savedFormEditHash(block: Block, settings: readonly string[]): string {
  return formDataHash(savedFormEditData(block, settings))
}

/**
 * The Form block without its edit: only `mode` and `form` stay in its props (a saved Form block has
 * no other props; the edit put in the settings), and its children go.
 */
export function withoutSavedFormEdit(block: Block): Block {
  const props = Object.fromEntries(Object.entries(block.props ?? {}).filter(([key]) => key === 'mode' || key === 'form'))
  const { [FORM_SLOT]: _children, ...slots } = block.slots ?? {}
  const next: Block = { ...block, props }
  if (Object.keys(slots).length > 0) next.slots = slots
  else delete next.slots
  return next
}

/** The edited saved forms of a layout ("Edit fields here"), in tree order. Not inside another Form block. */
export function savedFormEdits(layout: Layout): Block[] {
  const out: Block[] = []
  const visit = (list: readonly Block[]) => {
    for (const block of list) {
      if (block.type === FORM_BLOCK) {
        if (isSavedFormEdit(block)) out.push(block)
        continue
      }
      for (const children of Object.values(block.slots ?? {})) visit(children)
    }
  }
  visit(layout.blocks)
  return out
}

/** The layout with the edits of these Form blocks cleared (`withoutSavedFormEdit`). The same layout when none is there. */
export function withoutSavedFormEdits(layout: Layout, ids: ReadonlySet<string>): Layout {
  if (ids.size === 0) return layout
  let changed = false
  const visit = (list: Block[]): Block[] =>
    list.map((block) => {
      if (ids.has(block.id) && isSavedFormEdit(block)) {
        changed = true
        return withoutSavedFormEdit(block)
      }
      if (!block.slots) return block
      const slots = Object.fromEntries(Object.entries(block.slots).map(([name, children]) => [name, visit(children)]))
      return Object.entries(slots).some(([name, children]) => children !== block.slots?.[name]) ? { ...block, slots } : block
    })
  const blocks = visit(layout.blocks)
  return changed ? { ...layout, blocks } : layout
}

/** What the publish does with one edited saved form. */
export type SavedFormEditPlan =
  /** The copy names another form than the block shows (the editor picked another form): drop it. */
  | { action: 'drop' }
  /** Nothing changed on the page: drop the copy, write nothing. */
  | { action: 'unchanged' }
  /** The form changed somewhere else since the copy was made, and the page changed it too. */
  | { action: 'conflict' }
  /** Write the copy to the form. */
  | { action: 'write'; data: Record<string, unknown> }

/**
 * The publish's decision for an edited Form block. `current`: the form as stored now, as a copy
 * (`savedFormEditContent` of the stored form), or null when it no longer exists.
 */
export function planSavedFormEdit(block: Block, current: SavedFormEditContent | null, settings: readonly string[]): SavedFormEditPlan {
  const edit = formEditOf(block.props)
  const formId = formIdOf(block.props?.form)
  if (!edit || formId === null || String(edit.form) !== String(formId) || !current) return { action: 'drop' }
  const title = typeof current.props.title === 'string' ? current.props.title : ''
  const data = savedFormEditData(block, settings, title)
  const hash = formDataHash(data)
  if (hash === edit.hash) return { action: 'unchanged' }
  if (current.edit.hash !== edit.hash) return hash === current.edit.hash ? { action: 'unchanged' } : { action: 'conflict' }
  return { action: 'write', data }
}
