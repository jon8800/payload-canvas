'use client'

// The `integrations` field in Payload's own form editor ("All fields"). It reads the form's fields
// from the form on the screen, so a field added a moment ago can be matched before saving.

import { FieldLabel, useAllFormFields, useDocumentInfo, useField } from '@payloadcms/ui'
import type { JSONFieldClientComponent } from 'payload'
import { reduceFieldsToValues } from 'payload/shared'
import { useMemo } from 'react'

import { IntegrationsEditor, type EditorField } from './IntegrationsEditor'

type Row = { blockType?: string; name?: string; label?: string; options?: EditorField['options'] }

export const FormIntegrationsField: JSONFieldClientComponent = function FormIntegrationsField({ path, field, readOnly }) {
  const { value, setValue, disabled } = useField<unknown>({ path })
  const { id } = useDocumentInfo()
  const [state] = useAllFormFields()
  const { fields, title } = useMemo(() => {
    const data = reduceFieldsToValues(state, true) as { fields?: Row[]; title?: unknown }
    const rows = Array.isArray(data.fields) ? data.fields : []
    return {
      title: typeof data.title === 'string' && data.title ? data.title : 'Form',
      fields: rows.flatMap((row): EditorField[] => (row?.name ? [{ name: row.name, label: row.label || row.name, blockType: row.blockType ?? 'text', options: row.options }] : [])),
    }
  }, [state])
  return (
    <div className="field-type form-integrations-field">
      <FieldLabel label={field.label} path={path} as="h3" />
      <IntegrationsEditor value={value} onChange={setValue} fields={fields} form={{ id: id === undefined ? null : String(id), title }} path={path} readOnly={Boolean(readOnly || disabled)} />
    </div>
  )
}
