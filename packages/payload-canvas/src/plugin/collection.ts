// Adds the builder to one collection: its fields, hooks, admin views and Publish button.

import type { CollectionBeforeChangeHook, CollectionConfig, Field, JSONField, RichTextField } from 'payload'

import { cssFieldName, richTextFieldName } from '../core/blocks'
import type { FieldRegistry } from '../core/fieldSemantics'
import type { PayloadBlocksStorage } from '../core/payloadBlocks'
import { EMPTY_LAYOUT, type BlockDefinition, type BuilderClientConfig, type LocaleSettings } from '../core/types'
import type { CssOptions } from '../css'
import type { SessionManager } from '../live'
import type { WriteGate } from '../live/writeGate'
import { formSyncAfterCreate, sectionFormSync, type SourceField } from './formsSync'
import {
  keepLockBeforeOperation,
  layoutAfterChange,
  layoutAfterRead,
  layoutBeforeChange,
  payloadBlocksAfterChange,
  payloadBlocksBeforeChange,
  recordOverrideAccess,
  type BindingCheck,
  type FormSync,
} from './hook'

const LAYOUT_FIELD_COMPONENT = 'payload-canvas/client#LayoutField'
const BUILDER_TAB_COMPONENT = 'payload-canvas/client#BuilderTab'
const DOCUMENT_EDIT_VIEW_COMPONENT = 'payload-canvas/client#DocumentEditView'
const PUBLISH_BUTTON_COMPONENT = 'payload-canvas/client#PublishButton'
const BUILDER_REDIRECT_COMPONENT = 'payload-canvas/rsc#BuilderRedirect'
const LAYOUT_DIFF_COMPONENT = 'payload-canvas/rsc#LayoutDiff'
const NO_DIFF_COMPONENT = 'payload-canvas/rsc#NoDiff'
/** Publish and Unpublish for the rows selected in a builder collection's list (admin/list/BulkStatusActions.tsx). */
export const BULK_STATUS_COMPONENT = 'payload-canvas/client#BulkStatusActions'

/**
 * The collection's `beforeListTable` components with the list's Publish and Unpublish. The
 * component shows nothing for a collection without drafts or a user who may not update.
 */
function withBulkStatus<T>(components: T[] | undefined): Array<T | typeof BULK_STATUS_COMPONENT> {
  const list = components ?? []
  return list.some((component) => component === BULK_STATUS_COMPONENT) ? list : [...list, BULK_STATUS_COMPONENT]
}

/**
 * Forms on pages: the form sync after a create (`formSyncAfterCreate`), and for saved sections the
 * sync of their `blocks` after `syncSectionBlocks` (`sectionFormSync`).
 */
export function withFormSyncHooks(collection: CollectionConfig, args: { collection: string; field: string; isSections: boolean; formSync: FormSync }): CollectionConfig {
  const source: SourceField = args.isSections ? { field: 'blocks', blocks: 'list' } : { field: args.field, blocks: 'layout' }
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeChange: [
        ...(collection.hooks?.beforeChange ?? []),
        ...(args.isSections ? [sectionFormSync({ collection: args.collection, layoutField: args.field, formSync: args.formSync })] : []),
      ],
      afterChange: [...(collection.hooks?.afterChange ?? []), formSyncAfterCreate({ collection: args.collection, source, formSync: args.formSync })],
    },
  }
}

type EditViews = Extract<
  NonNullable<
    NonNullable<NonNullable<NonNullable<CollectionConfig['admin']>['components']>['views']>['edit']
  >,
  { root?: never }
>

type AddBuilderArgs = {
  field: string
  clientConfig: BuilderClientConfig
  blocks: BlockDefinition[]
  css: CssOptions
  sessions: SessionManager
  bindings?: BindingCheck
  /** beforeChange hooks that run after the layout hook. */
  afterLayout?: CollectionBeforeChangeHook[]
  /** More server-owned fields the stale-save check leaves out (the references field). */
  ownFields?: readonly string[]
  /** The props' validate, hooks and access. */
  fieldRegistry: FieldRegistry
  /** The locales of localized props, or null. */
  localization: LocaleSettings | null
  /** One save at a time per document. */
  writeGate: WriteGate
  /** The builder field is the collection's own Payload blocks field: its block types. */
  payloadBlocks?: PayloadBlocksStorage
  /** Forms on pages: writes the page's Form blocks to the forms collection (`pageFormSync`). */
  formSync?: FormSync
}

/**
 * The collection's `admin` with the builder: the "Builder" tab and view, the builder's Publish
 * button, the list's Status column and its Publish and Unpublish for selected rows.
 */
function builderAdmin(collection: CollectionConfig, clientConfig: BuilderClientConfig): CollectionConfig['admin'] {
  const views = collection.admin?.components?.views
  if (views?.edit?.root) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" replaces the whole document view (admin.components.views.edit.root). The Builder tab cannot be added.`,
    )
  }
  // The "Builder" tab links to the full-screen view. Its own path (the old tab URL) redirects there.
  // Payload's edit view type mixes an index signature with known keys, so a literal never fits.
  const edit = {
    ...views?.edit,
    ...openInBuilderView(views?.edit, clientConfig),
    builder: {
      Component: BUILDER_REDIRECT_COMPONENT,
      path: '/builder',
      tab: { Component: BUILDER_TAB_COMPONENT },
    },
  } as EditViews
  return {
    ...collection.admin,
    // A Status column (Draft / Published) in the list, unless the app chose its own columns.
    ...(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts && !collection.admin?.defaultColumns
      ? { defaultColumns: [collection.admin?.useAsTitle ?? 'id', '_status', 'updatedAt'] }
      : {}),
    components: {
      ...collection.admin?.components,
      beforeListTable: withBulkStatus(collection.admin?.components?.beforeListTable),
      // The builder's settings drawer must not show a second Publish (see settingsDrawer.tsx).
      // A collection with its own Publish button keeps it.
      edit: {
        ...collection.admin?.components?.edit,
        PublishButton: collection.admin?.components?.edit?.PublishButton ?? PUBLISH_BUTTON_COMPONENT,
      },
      views: { ...views, edit },
    },
  }
}

export function addBuilder(collection: CollectionConfig, args: AddBuilderArgs): CollectionConfig {
  if (args.payloadBlocks) return addPayloadBlocksBuilder(collection, args, args.payloadBlocks)
  const { field, clientConfig, blocks, css, sessions, bindings, afterLayout = [], ownFields, fieldRegistry, localization, formSync } = args
  const cssField = cssFieldName(field)
  const gate = args.writeGate.hooks(collection.slug)

  // An existing field with this name (also inside rows, collapsibles or unnamed tabs) is reused
  // and moved to the top level.
  const { fields, found } = takeField(collection.fields, field)
  if (found && found.type !== 'json') {
    throw new Error(wrongFieldTypeMessage(collection.slug, field, found.type))
  }
  // (A `blocks` field never gets here: addPayloadBlocksBuilder edits it in place.)
  if (fields.some((f) => 'name' in f && f.name === cssField)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${cssField}". The plugin needs this name for the generated CSS.`,
    )
  }

  const base: JSONField = found ?? { name: field, type: 'json', defaultValue: { ...EMPTY_LAYOUT, blocks: [] } }
  const layoutField: JSONField = {
    ...base,
    // Field logic of block props (plugin/hook.ts): the operation's overrideAccess for field access,
    // and the props' afterRead hooks and read access on every read.
    hooks: {
      ...base.hooks,
      beforeValidate: [recordOverrideAccess(), ...(base.hooks?.beforeValidate ?? [])],
      afterRead: [...(base.hooks?.afterRead ?? []), layoutAfterRead({ field, blocks, registry: fieldRegistry, localization })],
    },
    admin: {
      ...base.admin,
      components: { ...base.admin?.components, Field: LAYOUT_FIELD_COMPONENT, Diff: base.admin?.components?.Diff ?? LAYOUT_DIFF_COMPONENT },
      custom: { ...base.admin?.custom, builder: clientConfig },
    },
  }
  const generatedCssField: JSONField = {
    name: cssField,
    type: 'json',
    // Hidden, and no row of generated CSS in Versions > compare.
    admin: { hidden: true, components: { Diff: NO_DIFF_COMPONENT } },
    // A virtual layout (saved sections) needs no stored CSS: the site never renders it directly.
    ...(base.virtual ? { virtual: true } : {}),
  }
  const richText = richTextSupportField(blocks, field)
  if (richText && fields.some((f) => 'name' in f && f.name === richText.name)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${richText.name}". The plugin needs this name for rich text block props.`,
    )
  }

  return {
    ...collection,
    // The write gate refuses bulk updates (live/writeGate.ts): the list view does not offer them.
    // Publish and Unpublish come back through BULK_STATUS_COMPONENT, which saves each document by ID.
    disableBulkEdit: true,
    fields: [...fields, layoutField, generatedCssField, ...(richText ? [richText] : [])],
    // Payload's document lock stays on: it protects the other fields in the Edit view and the
    // settings drawer. The builder view never takes it; the plugin's own saves keep it.
    hooks: {
      ...collection.hooks,
      // One save at a time per document (live/writeGate.ts): the session's layout saves, the
      // settings drawer's autosave and the region fields endpoint never overwrite each other.
      beforeOperation: [...(collection.hooks?.beforeOperation ?? []), gate.beforeOperation, keepLockBeforeOperation({ collection: collection.slug })],
      afterOperation: [...(collection.hooks?.afterOperation ?? []), gate.afterOperation],
      afterError: [...(collection.hooks?.afterError ?? []), gate.afterError],
      beforeChange: [
        ...(collection.hooks?.beforeChange ?? []),
        layoutBeforeChange({ collection: collection.slug, field, cssField, blocks, css, sessions, bindings, ownFields, fieldRegistry, localization, formSync }),
        ...afterLayout,
      ],
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        layoutAfterChange({ collection: collection.slug, sessions, writeGate: args.writeGate, props: { field, blocks, registry: fieldRegistry, localization } }),
      ],
    },
    admin: builderAdmin(collection, clientConfig),
  }
}

/**
 * The builder on a collection whose builder field is its own Payload `blocks` field: the field
 * stays exactly as the collection declares it (place, editor, hooks, validation, access, versions),
 * and no other field holds the content. The builder adds the Builder tab and view, the write gate,
 * the stale-save check and the handover of saves from elsewhere to the live session.
 */
function addPayloadBlocksBuilder(collection: CollectionConfig, args: AddBuilderArgs, storage: PayloadBlocksStorage): CollectionConfig {
  const { field, clientConfig, sessions, ownFields = [] } = args
  const gate = args.writeGate.hooks(collection.slug)
  // The inspector edits rich text props with Payload's editor through a virtual field (no column).
  const richText = richTextSupportField(storage.blocks as BlockDefinition[], field)
  if (richText && collection.fields.some((f) => 'name' in f && f.name === richText.name)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${richText.name}". The plugin needs this name for rich text block props.`,
    )
  }
  // The builder view reads its config from here: a hidden virtual field, so the blocks field stays untouched.
  const configField: JSONField = {
    name: builderConfigFieldName(field),
    type: 'json',
    virtual: true,
    admin: { hidden: true, disableListColumn: true, disableListFilter: true, custom: { builder: clientConfig } },
  }
  const skip = [builderConfigFieldName(field), ...(richText ? [richText.name] : []), ...ownFields]
  return {
    ...collection,
    // The write gate refuses bulk updates (live/writeGate.ts): the list view does not offer them.
    // Publish and Unpublish come back through BULK_STATUS_COMPONENT, which saves each document by ID.
    disableBulkEdit: true,
    fields: [...collection.fields, configField, ...(richText ? [richText] : [])],
    hooks: {
      ...collection.hooks,
      beforeOperation: [...(collection.hooks?.beforeOperation ?? []), gate.beforeOperation, keepLockBeforeOperation({ collection: collection.slug })],
      afterOperation: [...(collection.hooks?.afterOperation ?? []), gate.afterOperation],
      afterError: [...(collection.hooks?.afterError ?? []), gate.afterError],
      beforeChange: [...(collection.hooks?.beforeChange ?? []), payloadBlocksBeforeChange({ collection: collection.slug, field, skip })],
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        payloadBlocksAfterChange({ collection: collection.slug, field, sessions, writeGate: args.writeGate }),
      ],
    },
    admin: builderAdmin(collection, clientConfig),
  }
}

/**
 * `editor.openInBuilder`: the default edit view becomes `DocumentEditView`, which opens a saved
 * document in the builder and otherwise renders Payload's own edit view. A collection with its own
 * default edit view keeps it.
 */
function openInBuilderView(edit: Record<string, unknown> | undefined, clientConfig: BuilderClientConfig): { default?: { Component: string } } {
  if (!clientConfig.editor.openInBuilder || edit?.default) return {}
  return { default: { Component: DOCUMENT_EDIT_VIEW_COMPONENT } }
}

/**
 * A block definition without the style controls a Payload blocks field cannot store. A block with
 * class keys (a form field's `cssClass` and `partClasses`) keeps the classes those keys store.
 */
export function withoutStyles(def: BlockDefinition): BlockDefinition {
  const keys = def.payload?.classKeys
  const { defaultClassName: _defaultClassName, parts, ...rest } = def
  return {
    ...rest,
    ...(keys?.partClassName && parts ? { parts } : {}),
    ...(keys?.className && def.defaultClassName ? { defaultClassName: def.defaultClassName } : {}),
    styles: Boolean(keys?.className),
  }
}

/** Name of the hidden virtual field that carries the builder's config for a Payload blocks field. */
export function builderConfigFieldName(field: string): string {
  return `${field}Builder`
}

/** The error for a layout field name that a field of another type already uses. */
function wrongFieldTypeMessage(collection: string, field: string, type: string): string {
  const suggestion = field === 'builderLayout' ? 'builder' : 'builderLayout'
  const intro = `[websiteBuilder] Collection "${collection}" already has a "${type}" field named "${field}". The builder stores its layout in a "json" field.`
  if (type === 'blocks') {
    // The builder edits a top-level blocks field itself. Here the field is somewhere it cannot reach.
    return (
      `[websiteBuilder] Collection "${collection}" has a "blocks" field named "${field}" that is not at the top level (or in rows, collapsibles or unnamed tabs). ` +
      'Move it there, and the builder edits that field itself. See "Using existing Payload blocks" in the payload-canvas docs.'
    )
  }
  return `${intro} Pick another name: websiteBuilder({ collections: { ${collection}: { field: '${suggestion}' } } }).`
}

/** The first richText field in a list of fields (at any depth) that matches `test`. */
function findRichText(fields: readonly Field[], test: (f: RichTextField) => boolean): RichTextField | undefined {
  for (const f of fields) {
    if (f.type === 'richText' && test(f)) return f
    const nested =
      f.type === 'tabs'
        ? f.tabs.flatMap((tab) => tab.fields)
        : f.type === 'blocks'
          ? (f.blocks ?? []).flatMap((b) => (typeof b === 'string' ? [] : b.fields))
          : 'fields' in f && Array.isArray(f.fields)
            ? f.fields
            : []
    const found = findRichText(nested, test)
    if (found) return found
  }
  return undefined
}

/**
 * A hidden, virtual richText field (no database column). The block inspector renders Payload's
 * Lexical editor through it (`RenderLexical` needs a real field config). It uses the editor of the
 * first block richText field that sets one, otherwise the app's default editor.
 * `undefined` when no block has a richText prop.
 */
function richTextSupportField(blocks: BlockDefinition[], layoutField: string): RichTextField | undefined {
  const all = blocks.flatMap((block) => block.fields)
  if (!findRichText(all, () => true)) return undefined
  const editor = findRichText(all, (f) => Boolean(f.editor))?.editor
  return {
    name: richTextFieldName(layoutField),
    type: 'richText',
    virtual: true,
    // Payload makes virtual fields read-only unless readOnly is explicitly false.
    admin: { hidden: true, readOnly: false },
    ...(editor ? { editor } : {}),
  }
}

/**
 * Finds a field by name at the data top level: directly, or inside rows, collapsibles and
 * unnamed tabs. Returns the field list without it.
 */
export function takeField(fields: Field[], name: string): { fields: Field[]; found?: Field } {
  let found: Field | undefined
  const walk = (list: Field[]): Field[] =>
    list.flatMap((f): Field[] => {
      if (found) return [f]
      if ('name' in f && f.name === name) {
        found = f
        return []
      }
      if (f.type === 'row' || f.type === 'collapsible') return [{ ...f, fields: walk(f.fields) }]
      if (f.type === 'tabs') {
        return [{ ...f, tabs: f.tabs.map((tab) => ('name' in tab && tab.name ? tab : { ...tab, fields: walk(tab.fields) })) }]
      }
      return [f]
    })
  const result = walk(fields)
  return { fields: found ? result : fields, found }
}
