'use client'

import {
  CheckboxInput,
  DatePicker,
  FieldLabel,
  RelationshipInput,
  SelectInput,
  TextareaInput,
  TextInput,
  UploadInput,
  useConfig,
} from '@payloadcms/ui'
import { Fragment, useEffect, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { Field, OptionObject } from 'payload'

import { getBlockDefinition, hasStaticDefault } from '../../core'
import type { Block } from '../../core/types'

import { ArrayField } from './fields/ArrayField'
import { isStructuralChange } from './fields/arrayState'
import { CheckedTextField, NumberField } from './fields/CheckedInputs'
import { FocalField } from './fields/FocalField'
import { FieldSection, FieldTabs, GroupField, PanelSection } from './fields/GroupField'
import { JsonField } from './fields/JsonField'
import { QueryFiltersField } from './fields/QueryFiltersField'
import { ListWhereField } from './fields/ListWhereField'
import { ManyValuesField } from './fields/ManyValuesField'
import { PointField } from './fields/PointField'
import { RelatedField } from './fields/RelatedField'
import { RichTextField } from './fields/RichTextField'
import { FormFieldNameField } from './fields/FormFieldName'
import { MergeTagsFrame } from './fields/MergeTags'
import { FIELD_NAME_MARKER, FieldNameNote, FormBlockActions } from './fields/FormBlock'
import { FORM_ACTIONS_MARKER, PANEL_SECTION_MARKER, PLAIN_GROUP_MARKER } from '../../forms/pageForms'
import { MERGE_TAGS_MARKER } from '../../forms/fieldConfigs'
import { FORM_INTEGRATIONS_MARKER } from '../../forms/integrations/types'
import { FormIntegrationsPanel } from './fields/FormIntegrations'
import { SortField } from './fields/SortField'
import { fieldMergeKey } from './fields/undoPath'
import { asId, formatProblem, fromRelationshipInput, isFieldVisible, toRelationshipInput, type FieldShape } from './fields/values'
import { isRecord } from '../../core/plainObject'
import { FieldAccessFrame, FieldAccessProvider, HiddenFieldsNote, useFieldAccessCheck } from './fields/access'
import { FieldProblem, FieldProblemsProvider } from './fields/FieldProblems'
import { LocaleFieldFrame, LocaleFieldsProvider, useInspectorProps, useLocalePlaceholder } from './locale/LocaleField'
import { GenerateImage } from './generate/GenerateImage'
import { focusedField, propPathOf } from './live/field'
import { PeerFieldNote } from './live/PresenceUI'
import { contentModeFields, useContentMode } from './contentMode'
import { useRuntime } from './runtime'
import { BindingScopeProvider, FieldSlot } from './templates/Bindable'
import { VisibilityField } from './templates/Visibility'
import './fields/fields.css'

type Props = {
  readonly field: Field
  /** Unique, non-form path. Payload uses it for element ids only. It is never written to form state. */
  readonly path: string
  readonly value: unknown
  readonly onChange: (value: unknown) => void
  /** The other values of the same object (block props, group or row), for fields that read a sibling. */
  readonly siblings?: Record<string, unknown>
  /** Sets several props of the same object in one change. `undefined` removes a prop. */
  readonly onSiblingsChange?: (patch: Record<string, unknown>) => void
}

/** The value of a sibling prop named in `admin.custom` (for example the list's `collection`), when it is text. */
const siblingText = (siblings: Record<string, unknown> | undefined, name: string | undefined) => {
  const value = name ? siblings?.[name] : undefined
  return typeof value === 'string' ? value : undefined
}

function text(value: unknown): string | undefined {
  if (typeof value === 'string') return value || undefined
  if (isRecord(value)) {
    if (typeof value.en === 'string') return value.en
    return Object.values(value).find((v): v is string => typeof v === 'string')
  }
  return undefined
}

export function fieldLabel(field: Field): string {
  const label = 'label' in field ? text(field.label) : undefined
  if (label) return label
  const name = 'name' in field ? field.name : ''
  return name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
}

function fieldDescription(field: Field): string | undefined {
  return text((field.admin as { description?: unknown } | undefined)?.description)
}

/** Words from an option value, for options whose label was a function (it does not reach the admin). */
const valueWords = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

function toOptions(options: unknown[]): OptionObject[] {
  return options.map((o) => {
    if (typeof o === 'string') return { label: o, value: o }
    const option = o as OptionObject
    return option.label === undefined || option.label === null ? { ...option, label: valueWords(String(option.value)) } : option
  })
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
}

/** The id Payload's CheckboxInput puts on its <input>. Must be a valid, unique HTML id. */
const domId = (path: string) => `field-${path.replace(/\W/g, '__')}`

function Unsupported({ label, reason }: { label: string; reason: string }) {
  return (
    <p className="builder-editor__hint">
      {label}: {reason}
    </p>
  )
}

/**
 * Maps one Payload field config to Payload's public controlled input component.
 * The inputs read `value` and report changes through `onChange`. They never touch Payload form state.
 * Adapters: UploadInput needs `api` and emits the stored shape itself. RelationshipInput uses
 * `{ relationTo, value }`: we store IDs, or `{ relationTo, value: id }` for polymorphic fields.
 * SelectInput returns the option object. DatePicker returns a Date, stored as an ISO string.
 */
export function RenderBlockField({ field, onChange, path, value, siblings, onSiblingsChange }: Props) {
  const { config } = useConfig()
  // In another locale, an untranslated text shows the fallback language's text as its placeholder.
  const localePlaceholder = useLocalePlaceholder(path)
  const label = fieldLabel(field)
  const description = fieldDescription(field)
  const required = 'required' in field ? Boolean(field.required) : false
  // A missing value renders as the field's default; a cleared one (`null`, `''`) renders empty.
  const missing = value === undefined
  const textDefault = missing && 'defaultValue' in field && typeof field.defaultValue === 'string' ? field.defaultValue : undefined
  // `admin.placeholder`: a hint inside the empty input ("100vw", the site's default label).
  const ownPlaceholder = text((field.admin as { placeholder?: unknown } | undefined)?.placeholder)
  const placeholder = localePlaceholder ?? textDefault ?? ownPlaceholder

  switch (field.type) {
    case 'text':
    case 'email': {
      // `admin.custom.builderFormField`: the name of another field of the same form (display conditions).
      if (field.admin?.custom?.builderFormField) {
        return <FormFieldNameField description={description} label={label} onChange={onChange} path={path} required={required} value={value} />
      }
      if (field.type === 'text' && field.hasMany) {
        return <ManyValuesField description={description} kind="text" label={label} onChange={onChange} path={path} required={required} value={value} />
      }
      // `admin.custom.builderSort`: a list's sort, as a field select and a direction.
      const sort = field.admin?.custom?.builderSort as { collectionField?: string } | undefined
      if (sort) {
        return <SortField collection={siblingText(siblings, sort.collectionField)} label={label} onChange={onChange} value={missing ? field.defaultValue : value} />
      }
      // `admin.custom.builderRelated`: a list's "Related to this page", which also sets the mode prop.
      const related = field.admin?.custom?.builderRelated as { collectionField?: string; modeField?: string } | undefined
      if (related?.modeField && onSiblingsChange) {
        const modeField = related.modeField
        return (
          <RelatedField
            collection={siblingText(siblings, related.collectionField)}
            field={value}
            label={label}
            mode={siblings?.[modeField]}
            onChange={(next, mode) => onSiblingsChange({ [field.name]: next, [modeField]: mode })}
          />
        )
      }
      if (field.admin?.custom?.builderFormat) {
        return (
          <CheckedTextField
            check={(input) => formatProblem(field as FieldShape, input)}
            description={description}
            label={label}
            onChange={onChange}
            path={path}
            placeholder={placeholder}
            required={required}
            value={asString(value)}
          />
        )
      }
      return (
        <TextInput
          description={description}
          label={label}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          path={path}
          placeholder={placeholder}
          required={required}
          value={asString(value)}
        />
      )
    }

    case 'number': {
      if (field.hasMany) {
        return <ManyValuesField description={description} kind="number" label={label} onChange={onChange} path={path} required={required} value={value} />
      }
      return (
        <NumberField
          description={description}
          label={label}
          limits={{ min: field.min, max: field.max, required }}
          onChange={onChange}
          path={path}
          placeholder={missing && typeof field.defaultValue === 'number' ? String(field.defaultValue) : ownPlaceholder}
          required={required}
          value={value}
        />
      )
    }

    case 'textarea':
    case 'code':
      return (
        <TextareaInput
          description={description}
          label={label}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
          path={path}
          placeholder={placeholder}
          required={required}
          rows={field.type === 'code' ? 8 : 4}
          value={asString(value)}
        />
      )

    case 'select':
    case 'radio': {
      const hasMany = field.type === 'select' && Boolean(field.hasMany)
      return (
        <SelectInput
          description={description}
          hasMany={hasMany}
          isClearable={!required && field.defaultValue == null}
          label={label}
          name={field.name}
          onChange={(option: { value: unknown } | { value: unknown }[] | null) =>
            onChange(Array.isArray(option) ? option.map((o) => o.value) : (option?.value ?? null))
          }
          options={toOptions(field.options)}
          path={path}
          required={required}
          value={
            hasMany
              ? Array.isArray(value)
                ? (value as string[])
                : []
              : typeof value === 'string'
                ? value
                : textDefault
          }
        />
      )
    }

    case 'checkbox':
      return (
        <CheckboxInput
          checked={missing ? field.defaultValue === true : value === true}
          id={domId(path)}
          label={label}
          name={path}
          // Unchecking stores `false`, so a field that defaults to true stays off.
          onToggle={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)}
        />
      )

    case 'upload': {
      const hasMany = Boolean(field.hasMany)
      const polymorphic = Array.isArray(field.relationTo)
      const current = hasMany ? (Array.isArray(value) ? value : []) : polymorphic ? value : asId(value)
      return (
        <>
        <UploadInput
          allowCreate
          api={config.routes.api}
          description={description}
          displayPreview
          hasMany={hasMany}
          isSortable={hasMany}
          label={label}
          maxRows={field.maxRows}
          // UploadInput emits the stored shape: an ID, IDs, or { relationTo, value } for polymorphic fields.
          onChange={(next: unknown) => onChange(next)}
          path={path}
          relationTo={field.relationTo}
          required={required}
          serverURL={config.serverURL}
          value={(current ?? undefined) as never}
        />
        {/* An icon takes an SVG, which image models do not make. */}
        {field.admin?.custom?.builderGenerate === false ? null : <GenerateImage hasMany={hasMany} onChange={onChange} relationTo={field.relationTo} value={value} />}
        </>
      )
    }

    case 'relationship': {
      const relationTo = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo]
      const polymorphic = Array.isArray(field.relationTo)
      const hasMany = Boolean(field.hasMany)
      const current = toRelationshipInput(value, relationTo, polymorphic, hasMany)
      const handle = (next: unknown) => onChange(fromRelationshipInput(next, polymorphic))
      const shared = { description, label, path, relationTo, required }
      return hasMany ? (
        <RelationshipInput {...shared} hasMany isSortable maxRows={field.maxRows} onChange={handle} value={current as never} />
      ) : (
        <RelationshipInput {...shared} hasMany={false} onChange={handle} value={current as never} />
      )
    }

    case 'date': {
      const pickerAppearance = field.admin?.date?.pickerAppearance ?? 'dayOnly'
      return (
        <div className="field-type date-time-field">
          <FieldLabel label={label} path={path} required={required} />
          <div className="field-type__wrap">
            <DatePicker
              onChange={(date: Date | null) => onChange(date ? date.toISOString() : null)}
              pickerAppearance={pickerAppearance}
              value={typeof value === 'string' ? value : undefined}
            />
          </div>
        </div>
      )
    }

    case 'json': {
      // `admin.custom.builderFormIntegrations`: a form's integrations (Slack, Mailchimp, …).
      if (field.admin?.custom?.[FORM_INTEGRATIONS_MARKER]) return <FormIntegrationsPanel onChange={onChange} path={path} siblings={siblings} value={value} />
      // `admin.custom.builderWhere`: a Payload where query, edited as condition rows.
      const where = field.admin?.custom?.builderWhere as { collectionField?: string } | undefined
      if (where) {
        const collection = where.collectionField ? siblings?.[where.collectionField] : undefined
        return (
          <ListWhereField
            collection={typeof collection === 'string' ? collection : undefined}
            description={description}
            label={label}
            onChange={onChange}
            path={path}
            required={required}
            value={value}
          />
        )
      }
      // `admin.custom.builderQueryFilters`: a collection list's URL filters, edited as rows.
      const queryFilters = field.admin?.custom?.builderQueryFilters as { collectionField?: string } | undefined
      if (queryFilters) {
        const collection = queryFilters.collectionField ? siblings?.[queryFilters.collectionField] : undefined
        return (
          <QueryFiltersField
            collection={typeof collection === 'string' ? collection : undefined}
            description={description}
            label={label}
            onChange={onChange}
            path={path}
            required={required}
            value={value}
          />
        )
      }
      return <JsonField description={description} label={label} onChange={onChange} path={path} required={required} value={value} />
    }

    case 'point':
      return <PointField description={description} label={label} onChange={onChange} path={path} required={required} value={value} />

    case 'blocks':
      // A blocks field inside a group or array of a block made by fromPayloadBlocks. Blocks fields at
      // the block's own level are slots and never reach the inspector.
      return (
        <JsonField
          description={description ?? 'Nested blocks, as JSON: [{ "blockType": "…", … }].'}
          label={label}
          onChange={onChange}
          path={path}
          required={required}
          value={value}
        />
      )

    case 'richText':
      return <RichTextField label={label} onChange={onChange} path={path} value={value} />

    case 'group': {
      // `admin.custom.builderFocal`: a focal point for the picture in a sibling upload prop.
      const focal = field.admin?.custom?.builderFocal as { image?: string; collection?: string } | undefined
      if (focal?.image) {
        return (
          <FocalField
            collection={focal.collection ?? 'media'}
            description={description}
            label={label}
            onChange={onChange}
            path={path}
            picture={siblings?.[focal.image]}
            value={value}
          />
        )
      }
      return (
        <GroupField
          fields={field.fields}
          label={label}
          description={description}
          plain={field.admin?.custom?.[PLAIN_GROUP_MARKER] === true}
          onChange={onChange}
          path={path}
          value={value}
        />
      )
    }

    case 'array':
      return (
        <ArrayField
          description={description}
          fields={field.fields}
          label={label}
          maxRows={field.maxRows}
          onChange={onChange}
          path={path}
          singular={text(field.labels?.singular)}
          value={value}
        />
      )

    default:
      return <Unsupported label={label} reason={`field type “${field.type}” is not supported in the inspector yet.`} />
  }
}

type FieldsProps = {
  readonly fields: Field[]
  /** The object the fields read from: block props, a group value or an array row. */
  readonly data: unknown
  readonly path: string
  /** Receives the whole new object. `undefined` when it became empty. */
  readonly onChange: (data: Record<string, unknown> | undefined) => void
  /**
   * Every field that shares `data`, when `fields` is only part of them (a row, a collapsible or an
   * unnamed tab). Conditions read sibling defaults from it. Default: `fields`.
   */
  readonly scope?: readonly Field[]
}

/**
 * Renders a list of fields against one object. Handles `admin.custom.builderCondition`, hidden
 * fields, and layout-only fields (row, collapsible, unnamed group, unnamed tabs) that share
 * the parent's data. Collapsibles get a small heading; a tabs field with several tabs gets a tab
 * strip (`FieldTabs`). Named tabs render as groups.
 */
export function RenderBlockFields({ fields, data, path, onChange, scope = fields }: FieldsProps) {
  const record = isRecord(data) ? data : {}
  // Field access of this user: unreadable fields are left out, read-only fields are locked.
  // `setField` copies `record`, so the values of hidden fields stay as they are.
  const accessOf = useFieldAccessCheck()
  const setField = (name: string, value: unknown, field?: { defaultValue?: unknown }) => {
    const next = { ...record }
    if (value !== undefined && value !== null && value !== '') next[name] = value
    // A cleared field with a default stores `null`: only a missing key gets the default when the
    // block renders, so the field stays empty (Payload keeps a cleared value too).
    else if (field && hasStaticDefault(field)) next[name] = null
    else delete next[name]
    onChange(Object.keys(next).length > 0 ? next : undefined)
  }
  // Several props in one change (one undo step): `undefined` removes a prop.
  const setFields = (patch: Record<string, unknown>) => {
    const next = { ...record }
    for (const [name, value] of Object.entries(patch)) {
      if (value === undefined) delete next[name]
      else next[name] = value
    }
    onChange(Object.keys(next).length > 0 ? next : undefined)
  }

  const out: ReactNode[] = []
  // Indexes in `out` of settings panel sections: neighbours share one box (see the end).
  const panelSections = new Set<number>()
  fields.forEach((field, index) => {
    if (!isFieldVisible(field as FieldShape, record, scope)) return
    // `admin.custom.builderFormActions`: the Form block's "Edit form" and "Move into this page".
    if (field.type === 'ui' && field.admin?.custom?.[FORM_ACTIONS_MARKER]) {
      out.push(<FormBlockActions key={`ui-${index}`} path={`${path}.${field.name}`} />)
      return
    }
    if (field.type === 'ui' || field.type === 'join') return

    if (field.type === 'collapsible') {
      const shared = <RenderBlockFields fields={field.fields} data={record} path={path} onChange={onChange} scope={scope} />
      const title = text(field.label)
      const folded = field.admin?.initCollapsed === true
      // A settings panel section (the Form block's General, Mail, …): the form builder's look.
      if (title && field.admin?.custom?.[PANEL_SECTION_MARKER]) {
        panelSections.add(out.length)
        out.push(
          <PanelSection key={`layout-${index}`} label={title} open={!folded}>
            {shared}
          </PanelSection>,
        )
        return
      }
      out.push(
        title ? (
          <FieldSection key={`layout-${index}`} label={title} description={folded ? text(field.admin?.description) : undefined} collapsed={folded ? true : undefined}>
            {shared}
          </FieldSection>
        ) : (
          <Fragment key={`layout-${index}`}>{shared}</Fragment>
        ),
      )
      return
    }
    if (field.type === 'row' || (field.type === 'group' && !('name' in field && field.name))) {
      out.push(<RenderBlockFields key={`layout-${index}`} fields={field.fields} data={record} path={path} onChange={onChange} scope={scope} />)
      return
    }
    if (field.type === 'tabs') {
      // One tab shows its fields as they are; several get a tab strip.
      const renderTab = (tabIndex: number, key: string): ReactNode => {
        const tab = field.tabs[tabIndex]
        if ('name' in tab && tab.name) {
          const name = tab.name
          const tabAccess = accessOf(`${path}.${name}`)
          if (!tabAccess.read) return null
          return (
            <FieldAccessFrame key={key} locked={!tabAccess.update}>
              <GroupField fields={tab.fields} label={text(tab.label) ?? name} onChange={(value) => setField(name, value)} path={`${path}.${name}`} value={record[name]} />
            </FieldAccessFrame>
          )
        }
        return <RenderBlockFields key={key} fields={tab.fields} data={record} path={path} onChange={onChange} scope={scope} />
      }
      if (field.tabs.length === 1) {
        out.push(renderTab(0, `tab-${index}-0`))
        return
      }
      const labels = field.tabs.map((tab, tabIndex) => text(tab.label) ?? ('name' in tab && tab.name ? tab.name : `Tab ${tabIndex + 1}`))
      out.push(<FieldTabs key={`tabs-${index}`} labels={labels} path={`${path}.tabs-${index}`} render={(tabIndex) => renderTab(tabIndex, `tab-${index}-${tabIndex}`)} />)
      return
    }
    if (!('name' in field) || !field.name) return
    const name = field.name
    const fieldPath = `${path}.${name}`
    const access = accessOf(fieldPath)
    if (!access.read) return
    const onFieldChange = (value: unknown) => setField(name, value, field)
    // `admin.custom.builderHeading`: a small heading above the field starts a group of fields.
    const heading = text(field.admin?.custom?.builderHeading)
    if (heading) {
      out.push(
        <h4 key={`heading-${name}`} className="builder-field-heading">
          {heading}
        </h4>,
      )
    }
    out.push(
      // `data-builder-field`: the field the focus is in, for collaborators ("Anna is editing this field").
      <div key={name} data-builder-field={fieldPath} style={{ display: 'contents' }}>
        <FieldAccessFrame locked={!access.update}>
          {/* In another locale: "Not translated" or "Translated" under a localized field. */}
          <LocaleFieldFrame path={fieldPath} name={name}>
            {/* The slot adds binding controls (templates, collection lists) around the normal input. */}
            <FieldSlot field={field} path={fieldPath} value={record[name]} onChange={onFieldChange} label={fieldLabel(field)}>
              {field.admin?.custom?.[FIELD_NAME_MARKER] ? (
                // A form field's name: renaming it in a form with submissions shows a warning.
                <FieldNameNote path={fieldPath} value={record[name]}>
                  <RenderBlockField field={field} path={fieldPath} value={record[name]} onChange={onFieldChange} siblings={record} onSiblingsChange={setFields} />
                </FieldNameNote>
              ) : field.admin?.custom?.[MERGE_TAGS_MARKER] ? (
                // `admin.custom.builderMergeTags`: an "Insert field" menu with the form's merge tags.
                <MergeTagsFrame value={record[name]} onChange={onFieldChange}>
                  <RenderBlockField field={field} path={fieldPath} value={record[name]} onChange={onFieldChange} siblings={record} onSiblingsChange={setFields} />
                </MergeTagsFrame>
              ) : (
                <RenderBlockField field={field} path={fieldPath} value={record[name]} onChange={onFieldChange} siblings={record} onSiblingsChange={setFields} />
              )}
            </FieldSlot>
          </LocaleFieldFrame>
        </FieldAccessFrame>
        <PeerFieldNote fieldPath={fieldPath} />
        {/* The message of the field's own `validate` function (checked on the server). */}
        <FieldProblem path={fieldPath} />
      </div>,
    )
  })
  if (panelSections.size === 0) return <>{out}</>
  // One box per run of panel sections, so they touch: one border between rows, no gap.
  const grouped: ReactNode[] = []
  out.forEach((node, i) => {
    if (!panelSections.has(i)) {
      grouped.push(node)
      return
    }
    if (panelSections.has(i - 1)) return
    const run: ReactNode[] = []
    for (let j = i; panelSections.has(j); j++) run.push(out[j])
    grouped.push(
      <div key={`panel-sections-${i}`} className="builder-panel-sections">
        {run}
      </div>,
    )
  })
  return <>{grouped}</>
}

/** The inspector field path (`data-builder-field`) of the field around `node`, or null. */
const fieldAt = (node: EventTarget | null) =>
  node instanceof Element ? (node.closest<HTMLElement>('[data-builder-field]')?.dataset.builderField ?? null) : null

/** Text inputs whose native undo the editor replaces with its own (see `onUndoKeys`). */
const TEXT_INPUT = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"], input[type="number"], input[type="tel"]'

/**
 * Ctrl+Z / Ctrl+Shift+Z (Cmd on a Mac) and Ctrl+Y in an inspector text input run the editor's undo
 * and redo, not the browser's text undo. Put it on the element around the inputs (`onKeyDown`).
 */
export function undoKeysHandler(runtime: ReturnType<typeof useRuntime>) {
  return (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey
    if (!mod || e.altKey || !(e.target instanceof Element) || !e.target.matches(TEXT_INPUT)) return
    const key = e.key.toLowerCase()
    const action = key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : null
    if (!action) return
    e.preventDefault()
    if (action === 'undo') runtime.store.undo()
    else runtime.store.redo()
  }
}

/**
 * The Content tab of the block inspector: every field of the selected block, with conditions.
 * Each changed prop becomes one `update` operation.
 *
 * Undo steps: typing in one field merges into one step until a pause of about a second
 * (MERGE_WINDOW_MS in the store) or until the field loses the focus. Two fields never merge, also
 * two fields of one array row or group (`fieldMergeKey`). Ctrl+Z in a text input runs this undo,
 * not the browser's, which groups typing in its own way and would add new edits.
 */
export function BlockContentFields({ block }: { readonly block: Block }) {
  const runtime = useRuntime()
  // `block` is the editor's locale view. Untranslated text props are left out: their fallback is
  // the placeholder, so typing starts a translation instead of editing the other language's text.
  const props = useInspectorProps(block)
  // Collaborators see the field the focus is in. Cleared when the inspector shows another block.
  const field = focusedField(runtime)
  useEffect(() => () => field.set(null), [field])
  const def = getBlockDefinition(runtime.config.blocks, block.type)
  // Content mode: only text, images and links, without bindings or visibility.
  const contentMode = useContentMode(runtime)
  if (!def) return <p className="builder-editor__hint">Unknown block type “{block.type}”.</p>
  const fields: Field[] = contentMode ? (contentModeFields(def, block) as unknown as Field[]) : def.fields
  if (fields.length === 0) {
    return <p className="builder-editor__hint">{contentMode ? 'Nothing to edit in this block. Pick a text, image or link inside it.' : 'This block has no content fields.'}</p>
  }

  const handleChange = (next: Record<string, unknown> | undefined) => {
    const after = next ?? {}
    const changed = Object.keys(after).filter((key) => after[key] !== props[key])
    const removed = Object.keys(props).filter((key) => !(key in after))
    if (changed.length === 0 && removed.length === 0) return
    const keys = [...changed, ...removed]
    runtime.store.apply(
      {
        type: 'update',
        id: block.id,
        ...(changed.length > 0 ? { props: Object.fromEntries(changed.map((key) => [key, after[key]])) } : {}),
        ...(removed.length > 0 ? { unsetProps: removed } : {}),
      },
      // Typing in a burst merges into one undo step; moving, adding or removing array rows does not.
      keys.length === 1 && !isStructuralChange() ? { mergeKey: fieldMergeKey(block.id, keys[0], props[keys[0]], after[keys[0]]) } : {},
    )
  }

  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const at = propPathOf(fieldAt(e.target) ?? '')
    field.set(at?.blockId === block.id ? at.path : null)
  }
  // Leaving a field ends its undo step. Focus moving inside one field (a select's menu) does not.
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const from = fieldAt(e.target)
    if (from !== null && from === fieldAt(e.relatedTarget)) return
    runtime.store.endMerge()
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) field.set(null)
  }
  const onUndoKeys = undoKeysHandler(runtime)

  const fieldList = (
    <FieldProblemsProvider block={block}>
      <LocaleFieldsProvider block={block}>
        <FieldAccessProvider block={block} prefix={`builder.${block.id}.`}>
          {/* `scope`: conditions of the shown fields still read every field of the block. */}
          <RenderBlockFields fields={fields} scope={def.fields} data={props} path={`builder.${block.id}`} onChange={handleChange} />
          <HiddenFieldsNote block={block} />
        </FieldAccessProvider>
      </LocaleFieldsProvider>
    </FieldProblemsProvider>
  )

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- delegates the undo keys of the inputs inside
    <div className="builder-editor__fields" onFocus={onFocus} onBlur={onBlur} onKeyDown={onUndoKeys}>
      {contentMode ? (
        fieldList
      ) : (
        <BindingScopeProvider block={block} prefix={`builder.${block.id}.`}>
          {fieldList}
          <VisibilityField block={block} />
        </BindingScopeProvider>
      )}
    </div>
  )
}
