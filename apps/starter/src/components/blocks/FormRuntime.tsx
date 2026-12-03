'use client'

// The running form: `CanvasForm` from payload-canvas holds the answers, the checks, the display
// conditions, the spam values (honeypot, fill time, Turnstile token) and the submission. The field
// blocks and the Submit button block read it with `useFormField` and `useFormSubmit`. This file adds
// the starter's look and the form without JavaScript.
//
// Without JavaScript the browser's own required checks still apply (CanvasForm sets noValidate only
// after hydration), and the form posts natively to /forms/submit, which redirects back with the
// result (FormResult.tsx): the server render then shows the confirmation or the problems.
import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { formResultAnchor, NO_SCRIPT_FORM_INPUT, NO_SCRIPT_RETURN_INPUT, type FormPartClasses } from 'payload-canvas/forms'
import { CanvasForm, type FormRendererField, type FormRendererSettings } from 'payload-canvas/forms/react'
import { formClasses } from './formClasses'
import { useFormResult } from './FormResult'

export const CONNECTION_ERROR = 'Your message was not sent. Check your connection and try again. Your text is still here.'

type Props = {
  /** The form's id in the forms collection. Null for a form built on a page that is not published yet. */
  formId: string | number | null
  /** Every field of the form, in order (the field blocks inside the Form block). */
  fields: FormRendererField[]
  settings: FormRendererSettings
  /** The canvas: nothing is sent, and inputs take no clicks (a click selects the field block). */
  preview: boolean
  parts: FormPartClasses
  className?: string
  attributes?: Record<string, string>
  /** The form's content: its field blocks, layout blocks and the Submit button block. */
  children: ReactNode
}

/** The `<form>` element with the form's state. A sent form shows the confirmation instead. */
export function FormRoot({ formId, fields, settings, preview, parts, className, attributes, children }: Props) {
  // A post without JavaScript came back with its result (never on the canvas).
  const result = useFormResult(formId)
  const posted = preview ? null : result
  const pathname = usePathname()
  // The result's anchor, so the redirect scrolls to it.
  const anchor = posted && !attributes?.id ? { id: formResultAnchor(posted.form) } : {}
  return (
    <CanvasForm
      formId={formId}
      fields={fields}
      settings={settings}
      preview={preview}
      parts={parts}
      messages={{ connection: CONNECTION_ERROR, spamCheck: 'Complete the check above the button, then send again.' }}
      initialResult={posted ? { status: posted.status, problems: posted.problems, message: posted.message } : null}
      className={className ?? formClasses.fields}
      honeypotClassName={formClasses.honeypot}
      // Without JavaScript: a native post to the site's route (with JavaScript, CanvasForm sends it).
      formProps={{ ...attributes, ...anchor, ...(preview ? {} : { method: 'post', action: '/forms/submit', encType: 'multipart/form-data' }) }}
      renderSent={(form) => (
        <div
          {...attributes}
          {...anchor}
          className={formClasses.success}
          aria-live="polite"
          tabIndex={-1}
          ref={(element) => {
            element?.focus()
          }}
        >
          <p className={formClasses.successTitle}>Message sent</p>
          <p className={formClasses.successText}>{form.confirmationText || 'Thank you. We will reply soon.'}</p>
          <button type="button" className={formClasses.again} onClick={form.reset}>
            Send another message
          </button>
        </div>
      )}
    >
      {children}
      {preview ? null : (
        <>
          <input type="hidden" name={NO_SCRIPT_FORM_INPUT} value={formId === null ? '' : String(formId)} />
          <input type="hidden" name={NO_SCRIPT_RETURN_INPUT} value={pathname ?? '/'} />
        </>
      )}
    </CanvasForm>
  )
}
