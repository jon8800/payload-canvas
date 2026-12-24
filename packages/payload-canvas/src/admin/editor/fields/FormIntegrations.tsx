'use client'

// `admin.custom.builderFormIntegrations`: a form's integrations in the builder. In the form
// builder's settings panel the fields are the layout's; on a page, those of the Form block.

import { useMemo } from 'react'

import { formFieldSlug } from '../../../forms/blocks'
import { formIdOf } from '../../../forms/pageForms'
import { IntegrationsEditor, type EditorField } from '../../integrations/IntegrationsEditor'
import { useRuntime } from '../runtime'
import { useEditor } from '../store'
import { formBlockAround, formFieldsAround } from './FormFieldName'

type Props = { readonly path: string; readonly value: unknown; readonly onChange: (value: unknown) => void; readonly siblings?: Record<string, unknown> }

export function FormIntegrationsPanel({ path, value, onChange, siblings }: Props) {
  const runtime = useRuntime()
  const layout = useEditor(runtime.store, (state) => state.view)
  const selectedId = useEditor(runtime.store, (state) => state.selectedId)
  const fields = useMemo(
    () =>
      formFieldsAround(layout, selectedId).flatMap((block): EditorField[] => {
        const props = (block.props ?? {}) as { name?: string; label?: string; options?: EditorField['options'] }
        return props.name ? [{ name: props.name, label: props.label || props.name, blockType: formFieldSlug(block.type) ?? 'text', options: props.options }] : []
      }),
    [layout, selectedId],
  )
  const block = formBlockAround(layout, selectedId)
  const id = block ? formIdOf(block.props?.form) : runtime.doc.meta.get().id
  const title = typeof siblings?.title === 'string' && siblings.title ? siblings.title : 'Form'
  return <IntegrationsEditor value={value} onChange={onChange} fields={fields} form={{ id: id === null ? null : String(id), title }} path={path} />
}
