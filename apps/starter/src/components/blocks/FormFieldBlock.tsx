'use client'

// One form field block (`formText`, `formEmail`, …): on a page inside a Form block, and in the
// form builder's canvas. `useFormField` (payload-canvas) gives what the field shows: inside a form
// its answer, error and display conditions; in a preview (the canvas, or no form around it) its
// default answer and its conditions as a note. A preview takes no clicks: a click selects the block.
//
// Classes: the block's own classes go on the field's box; each part (label, input, help text,
// error, options) takes the field's own part classes, else the form's (the Form block's Styles),
// else the defaults in formClasses.ts.
import type { BlockComponentProps } from 'payload-canvas/react'
import { useFormField } from 'payload-canvas/forms/react'
import { FormFieldView } from './FormParts'

type ContentProps = Pick<BlockComponentProps, 'props' | 'className' | 'partAttributes'> & {
  block: Pick<BlockComponentProps['block'], 'id' | 'type'>
  attributes?: Record<string, string>
}

/** The field as the form shows it. The Form block also uses it for a saved form on the canvas. */
export function FormFieldContent({ block, props, className, attributes, partAttributes }: ContentProps) {
  const state = useFormField({ block, props, className, partAttributes })
  if (!state.shown) return null
  return (
    <FormFieldView
      field={state.field}
      id={state.id}
      value={state.value}
      error={state.error}
      onChange={state.onChange}
      attributes={attributes}
      preview={state.preview}
      note={state.note}
      classes={state.classes}
    />
  )
}

/** Block component of every form field type. */
export function FormFieldBlock({ block, props, className, attributes, partAttributes }: BlockComponentProps) {
  return <FormFieldContent block={block} props={props} className={className} attributes={attributes} partAttributes={partAttributes} />
}
