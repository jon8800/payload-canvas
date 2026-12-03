'use client'

// The Form block (payload-canvas `formBlocks()`). "Build here": its children are the form (field
// blocks, layout blocks, a Submit button block), rendered by RenderLayout inside the `<form>`.
// "Use a saved form": the form of the forms collection in `form`. The site's `loadLayoutData` puts
// that form's fields in as child blocks, so both modes render through the same field blocks; the
// canvas shows a saved form read-only from the document. `formBlockView` (payload-canvas) reads
// all of this from the block's props.
// A client component: RenderLayout passes plain data only, so the server can render it directly.
import type { BlockComponentProps } from 'payload-canvas/react'
import { FORM_SLOT } from 'payload-canvas/forms'
import { formBlockView, partAttributesOf } from 'payload-canvas/forms/react'
import { FormFieldContent } from './FormFieldBlock'
import { FormRoot } from './FormRuntime'
import { SubmitContent } from './FormSubmitBlock'
import { formClasses } from './formClasses'

/** Block component of the Form block. */
export function FormBlock({ block, props, className, attributes, partAttributes, slots, mode }: BlockComponentProps) {
  const canvas = mode === 'canvas'
  const view = formBlockView({ block, props, partAttributes })
  // A saved form shows nothing until one is chosen; the canvas says so.
  if (view.needsForm) {
    if (!canvas) return null
    return (
      <div className={className} {...attributes}>
        <p className={formClasses.placeholder}>Form: choose a saved form in the block settings, or build the fields here.</p>
      </div>
    )
  }
  // Built here, the block is the `<form>`: its classes lay out its children. A saved form keeps the
  // block as a box around the form, whose fields wrap in a row as before.
  const build = view.mode === 'build'
  const root = (
    <FormRoot
      formId={view.formId}
      fields={view.fields}
      settings={view.settings}
      preview={canvas}
      parts={view.parts}
      className={build ? className : formClasses.fields}
      attributes={build ? attributes : undefined}
    >
      {/* The canvas does not load a saved form's fields as blocks: it shows them read-only. */}
      {view.savedFieldBlocks ? (
        <>
          {view.savedFieldBlocks.map((field) => (
            <FormFieldContent key={field.id} block={field} props={field.props ?? {}} className={field.className} partAttributes={partAttributesOf(field)} />
          ))}
          <SubmitContent label={null} />
        </>
      ) : (
        slots[FORM_SLOT]
      )}
      {/* Without a Submit button block the site still gets a button; the canvas asks for one. */}
      {view.hasSubmit ? null : canvas ? <p className={formClasses.placeholder}>Add a Submit button block to this form.</p> : <SubmitContent label={null} />}
    </FormRoot>
  )
  if (build) return root
  return (
    <div className={className} {...attributes}>
      {root}
    </div>
  )
}
