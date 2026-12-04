// What a site's Form block, field blocks and Submit button block need to know, worked out from the
// block data the renderer passes. Pure, no React: the starter and any site renderer share it, so a
// site writes only its own markup. Client-safe.

import type { Block } from '../../core/types'
import { formFieldSlug } from '../blocks'
import { FORM_EDIT_PROP, FORM_PARTS, FORM_SLOT, formBlockMode, formEditOf, formFieldsIn, formIdOf, formSubmitBlocks, type FormMode, type FormPartClasses, type FormPartName } from '../pageForms'
import { fieldBlockOf } from '../pageSync'
import type { FormRendererDoc, FormRendererField, FormRendererSettings } from './values'

/** The renderer's `partAttributes` (each part's attributes, its classes in `className`). */
export type PartAttributes = Record<string, Record<string, string> | undefined> | undefined

/** The classes of one field: its box (the block's own classes) and its parts. A missing part uses the site's default. */
export type FormFieldClasses = Partial<Record<'box' | 'label' | 'input' | 'help' | 'error' | 'options', string>>

/** True for a saved form as the renderer gets it (a loaded document, not an id). */
export function isFormDoc(value: unknown): value is FormRendererDoc {
  return typeof value === 'object' && value !== null && 'id' in value
}

/** A field block as the field the form checks and sends. */
export function formFieldOf(block: Pick<Block, 'id' | 'type' | 'props'>): FormRendererField {
  return { ...block.props, id: block.id, blockType: formFieldSlug(block.type) ?? 'text' } as FormRendererField
}

/** The form-wide part classes the Form block's Styles set, over the site's defaults. */
export function formPartClasses(partAttributes: PartAttributes, defaults: FormPartClasses = {}): FormPartClasses {
  const out: FormPartClasses = { ...defaults }
  for (const name of Object.keys(FORM_PARTS) as FormPartName[]) {
    const className = partAttributes?.[name]?.className
    if (className) out[name] = className
  }
  return out
}

/** A block's own part classes, shaped like the renderer's `partAttributes`. */
export function partAttributesOf(block: Pick<Block, 'partClassName'>): Record<string, Record<string, string>> {
  return Object.fromEntries(Object.entries(block.partClassName ?? {}).map(([name, value]) => [name, { className: value }]))
}

/** One field's classes: its box, then each part's own classes, else the form's (options have no form-wide classes). */
export function formFieldClasses(className: string | undefined, own: PartAttributes, form: FormPartClasses | undefined): FormFieldClasses {
  const part = (name: 'label' | 'input' | 'help' | 'error' | 'options') => own?.[name]?.className ?? (name === 'options' ? undefined : form?.[name])
  return { box: className, label: part('label'), input: part('input'), help: part('help'), error: part('error'), options: part('options') }
}

export type FormBlockViewInput = {
  block: Pick<Block, 'slots'>
  props: Record<string, unknown>
  partAttributes?: PartAttributes
  /** The site's default part classes, under the Form block's own. */
  defaultParts?: FormPartClasses
}

export type FormBlockView = {
  /** "build": the block holds its fields. "saved": it shows a form of the forms collection. */
  mode: FormMode
  /** True for a saved form that is not chosen yet: the site shows nothing, the canvas a note. */
  needsForm: boolean
  /** The form's id, or null for a form on a page that is not published yet. */
  formId: string | number | null
  /** The fields the form checks and sends, in order. */
  fields: FormRendererField[]
  /**
   * A saved form's fields as blocks, when the block has no children (the canvas: the site's
   * `loadLayoutData` puts them in as children). Render each with your field component, with
   * `partAttributesOf(block)`, and add a submit button. Null otherwise.
   */
  savedFieldBlocks: Block[] | null
  /** Built here: the block's own settings (drafts too), with the published form's spam protection. A saved form: its document. */
  settings: FormRendererSettings
  /** The form-wide part classes. */
  parts: FormPartClasses
  /** True when the form has a Submit button block (or shows a saved form, which gets one). */
  hasSubmit: boolean
}

/** The settings an edited saved Form block holds in its props: every prop but `mode`, `form` and the edit. */
function editedSettings(props: Record<string, unknown>): FormRendererSettings {
  const { mode: _mode, form: _form, [FORM_EDIT_PROP]: _edit, ...settings } = props
  return settings as FormRendererSettings
}

/** Everything a site's Form block component needs from its props. */
export function formBlockView({ block, props, partAttributes, defaultParts }: FormBlockViewInput): FormBlockView {
  const mode = formBlockMode(props, block.slots)
  const doc = isFormDoc(props.form) ? props.form : null
  const children = block.slots?.[FORM_SLOT] ?? []
  const savedFieldBlocks =
    mode === 'saved' && children.length === 0 && doc
      ? (Array.isArray(doc.fields) ? doc.fields : []).flatMap((row) => {
          const field = fieldBlockOf(row as Record<string, unknown>)
          return field ? [field] : []
        })
      : null
  const fieldBlocks = savedFieldBlocks ?? formFieldsIn(children)
  return {
    mode,
    needsForm: mode === 'saved' && !doc,
    formId: formIdOf(props.form),
    fields: fieldBlocks.map(formFieldOf),
    savedFieldBlocks,
    // Turnstile follows the published form, which the server checks. A saved form edited on the
    // page ("Edit fields here") shows the edited settings over the stored ones.
    settings:
      mode === 'build'
        ? { ...(props as FormRendererSettings), spamProtection: doc?.spamProtection ?? null }
        : formEditOf(props)
          ? { ...doc, ...editedSettings(props), spamProtection: doc?.spamProtection ?? null }
          : (doc ?? {}),
    parts: formPartClasses(partAttributes, defaultParts),
    hasSubmit: savedFieldBlocks !== null || formSubmitBlocks({ id: '', type: '', slots: block.slots }).length > 0,
  }
}
