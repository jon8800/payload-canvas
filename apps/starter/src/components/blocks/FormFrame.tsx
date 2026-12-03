// The form builder's page frame (server component): the form around its fields, as the site's
// Form block renders it. The canvas puts the live fields in `LayoutOutlet`; the submit button is the
// form settings region, so a click on it opens the form's settings.
//
// The field blocks inside `LayoutOutlet` are not this component's children, so they cannot take
// props from it. They read the form-wide looks from React context instead: `FormLookProvider`
// gives them the same part classes as a Form block on a page (a client component, fine here).
import { LayoutOutlet } from 'payload-canvas/react'
import type { CanvasFrameArgs } from 'payload-canvas/react/server'
import { FORM_SETTINGS_REGION } from 'payload-canvas/forms'
import { FormLookProvider } from 'payload-canvas/forms/react'
import { SubmitButton, type FormDoc } from './FormParts'
import { formClasses, formPartClasses } from './formClasses'

export function FormFrame({ doc, region }: Pick<CanvasFrameArgs, 'doc' | 'region'>) {
  const form = doc as FormDoc
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-12">
      <div className={formClasses.form}>
        <FormLookProvider parts={formPartClasses}>
          <LayoutOutlet className={formClasses.fields} />
        </FormLookProvider>
        <div className={formClasses.footer}>{region(FORM_SETTINGS_REGION, <SubmitButton label={form.submitButtonLabel} preview className={formPartClasses.button} />)}</div>
      </div>
    </main>
  )
}
