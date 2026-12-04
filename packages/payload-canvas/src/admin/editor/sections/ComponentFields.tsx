'use client'

// Components in the inspector. On a copy (a `sectionRef` block): the component's properties as
// normal fields, "Edit saved section" and how many places use it. In a saved section with
// properties: a banner with the same count. The property buttons are in ./PropertyControls.tsx.

import { useConfig, useRouteTransition } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import type { Field } from 'payload'

import { SECTION_REF_VALUES, sectionRefId } from '../../../blocks/builtins/sectionRef'
import {
  componentProperties,
  componentValuesOf,
  fieldValue,
  storedValue,
  toPlainText,
  type ComponentProperty,
  type ComponentValues,
} from '../../../core'
import type { Block } from '../../../core/types'
import { useContentMode } from '../contentMode'
import { Icon } from '../icons'
import { editSectionPath } from '../Library'
import { RenderBlockFields } from '../renderField'
import { useRuntime } from '../runtime'
import { useValue } from '../valueStore'
import { editsSection, usedInText, useOwnProperties, useUsedIn } from './components'
import './components.scss'

/** The input of a property on a copy: the bound field, named after the property, never required. */
function propertyField(property: ComponentProperty): Field {
  if (property.type === 'visible') return { name: property.name, label: property.label, type: 'checkbox' } as Field
  const base = (property.field ?? { type: 'json' }) as Record<string, unknown>
  const { defaultValue: _default, required: _required, localized: _localized, validate: _validate, ...rest } = base
  const admin = { ...(base.admin as Record<string, unknown> | undefined) }
  // The field's own help text stays (`admin.description`); its condition reads the master's fields.
  delete admin.condition
  if (admin.custom && typeof admin.custom === 'object') {
    const { builderCondition: _condition, ...custom } = admin.custom as Record<string, unknown>
    admin.custom = custom
  }
  if (property.type === 'text') admin.placeholder = toPlainText(property.default) ?? ''
  return { ...rest, name: property.name, label: property.label, admin } as unknown as Field
}

/**
 * Properties whose input shows the master's value until the copy sets its own (a switch or a
 * choice has no empty state that could mean "the component's value").
 */
const showsDefault = (property: ComponentProperty) => property.type === 'visible' || property.type === 'checkbox' || property.type === 'select'

/** What the property inputs show: the copy's values, and for switches and choices the master's. */
function inputData(properties: readonly ComponentProperty[], values: ComponentValues): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const property of properties) {
    const value = showsDefault(property) ? (values[property.name] ?? property.default) : fieldValue(property, values[property.name])
    if (value !== undefined) data[property.name] = value
  }
  return data
}

/** The values a copy stores after an edit. A switch or choice equal to the master's is left out. */
function nextValues(properties: readonly ComponentProperty[], data: Record<string, unknown> | undefined): ComponentValues {
  const values: ComponentValues = {}
  for (const property of properties) {
    const value = storedValue(property, data?.[property.name])
    if (value === undefined || (showsDefault(property) && value === property.default)) continue
    values[property.name] = value
  }
  return values
}

/** Opens a saved section in the full-screen builder. Back returns to this page. */
function useEditComponent(savedId: string | number | null) {
  const runtime = useRuntime()
  const router = useRouter()
  const { startRouteTransition } = useRouteTransition()
  const {
    config: { routes },
  } = useConfig()
  const collection = runtime.config.savedSections?.collection
  if (!collection || savedId === null) return null
  return () => {
    const href = editSectionPath(routes.admin, collection, savedId, `${window.location.pathname}${window.location.search}`)
    startRouteTransition(() => router.push(href))
  }
}

/** A copy of a component: its properties as fields, "Edit saved section" and the places that use it. */
export function ComponentValuesPanel({ block }: { block: Block }) {
  const runtime = useRuntime()
  const saved = useValue(runtime.sections.saved)
  useEffect(() => void runtime.sections.load(), [runtime.sections])
  const savedId = sectionRefId(block.props?.section)
  const section = savedId === null ? undefined : saved?.find((s) => s.savedId !== undefined && String(s.savedId) === String(savedId))
  // A section outside the loaded list (the newest 200) loads by its id; `null`: it does not exist.
  const [lookup, setLookup] = useState<{ id: string; found: boolean } | null>(null)
  const listed = Boolean(section)
  useEffect(() => {
    if (savedId === null || saved === null || listed) return
    let current = true
    void runtime.sections.find(savedId).then((found) => {
      if (current) setLookup({ id: String(savedId), found: found !== null })
    })
    return () => {
      current = false
    }
  }, [runtime.sections, savedId, saved, listed])
  const looking = savedId !== null && saved !== null && !section && lookup?.id !== String(savedId)
  const properties = useMemo(() => (section ? componentProperties(section.blocks, runtime.config.blocks) : []), [section, runtime.config.blocks])
  const usedIn = useUsedIn(runtime, section ? savedId : null)
  // Content mode: a client fills in this copy's values; the component itself is design.
  const contentMode = useContentMode(runtime)
  const edit = useEditComponent(section && !contentMode ? savedId : null)
  if (savedId === null) return null
  if (saved === null || looking) return <p className="builder-editor__hint">Loading the saved section…</p>
  if (!section) {
    return (
      <p className="builder-comp__missing">
        <Icon name="warning" size={14} /> This saved section was deleted. Pick another one, or delete this block.
      </p>
    )
  }

  const values = componentValuesOf(block.props)
  const onChange = (data: Record<string, unknown> | undefined) => {
    const next = nextValues(properties, data)
    const changed = properties.filter((p) => JSON.stringify(next[p.name]) !== JSON.stringify(values[p.name]))
    if (changed.length === 0) return
    runtime.store.apply(
      Object.keys(next).length > 0
        ? { type: 'update', id: block.id, props: { [SECTION_REF_VALUES]: next } }
        : { type: 'update', id: block.id, unsetProps: [SECTION_REF_VALUES] },
      // Typing in one field merges into one undo step.
      changed.length === 1 ? { mergeKey: `component:${block.id}:${changed[0]!.name}` } : {},
    )
  }

  const usedText = usedInText(usedIn)
  return (
    <section className="builder-comp" aria-label={`${section.label} properties`}>
      <div className="builder-comp__head">
        <Icon name="component" size={14} />
        <div className="builder-comp__title">
          <span className="builder-comp__name">{section.label}</span>
          {usedText && <span className="builder-comp__meta">{usedText}</span>}
        </div>
        {edit && (
          <button type="button" className="builder-comp__edit" onClick={edit}>
            Edit saved section
          </button>
        )}
      </div>
      {properties.length === 0 ? (
        <p className="builder-editor__hint">
          No properties yet. In the saved section, use the <Icon name="component" size={12} className="builder-comp__inline-icon" /> button next to a field to
          add one.
        </p>
      ) : (
        <>
          <RenderBlockFields
            fields={properties.map(propertyField)}
            data={inputData(properties, values)}
            path={`builder.${block.id}.${SECTION_REF_VALUES}`}
            onChange={onChange}
          />
          <p className="builder-editor__hint">Empty fields show the content of the saved section.</p>
        </>
      )}
    </section>
  )
}

/** In a saved section with properties: it is a component, and how many places use it. */
export function ComponentBanner() {
  const runtime = useRuntime()
  const own = editsSection(runtime)
  const properties = useOwnProperties(runtime)
  const meta = useValue(runtime.doc.meta)
  const usedIn = useUsedIn(runtime, own && properties.length > 0 ? meta.id : null)
  if (!own || properties.length === 0) return null
  const usedText = usedInText(usedIn)
  return (
    <div className="builder-comp__banner" role="note">
      <Icon name="component" size={14} />
      <p>
        <strong>Saved section</strong> with {properties.length} {properties.length === 1 ? 'property' : 'properties'}
        {usedText ? `. ${usedText}` : ''}. Changes show on every copy.
      </p>
    </div>
  )
}
