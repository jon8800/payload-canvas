'use client'

// The running form without markup of its own: answers, checks, display conditions, spam values
// and the submission. A site writes only its field views.
//
// - `useCanvasForm(options)`: the state of one form. Answers live in the form, or outside it
//   (`values` + `onValueChange`, for example a chat that shares them).
// - `<CanvasForm>`: the hook, the `<form>` element, the honeypot and the context the field blocks read.
// - `useCanvasFormContext()`: the running form around a field block, or null (the form builder's canvas).
// - `useFormField(...)` and `useFormSubmit(...)`: what one field block and the Submit button block show.
// - `<FormLookProvider>`: the form-wide part classes and a site's own look name, for field blocks
//   outside a running form (the form builder's page frame). A running form provides them too.

import { createContext, use, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type FormHTMLAttributes, type ReactNode, type RefObject } from 'react'

import { AB_FORM_EVENT } from '../../abtests/shared'
import { formFieldSlug } from '../blocks'
import { describeConditions, hiddenFormFields } from '../conditions'
import type { FormPartClasses } from '../pageForms'
import { safeRedirectUrl } from '../redirect'
import { HONEYPOT_NAME, type FormSpamValues } from '../spamSettings'
import { formFieldClasses, type FormFieldClasses, type PartAttributes } from './formBlock'
import {
  formConditionValues,
  formInputProblem,
  formRefusal,
  formSubmissionBody,
  initialFormValues,
  isFileList,
  isNamedFormField,
  richTextToPlain,
  type FormFailure,
  type FormInputValue,
  type FormInputValues,
  type FormRendererField,
  type FormRendererSettings,
  type NamedFormField,
} from './values'

export type FormStatus = 'idle' | 'submitting' | 'sent' | 'error'

/** The texts the form shows itself. Each has a default. */
export type CanvasFormMessages = {
  /** A network error or a server error. */
  connection: string
  /** A form on a page that is not published yet. */
  notLive: string
  /** The spam check (Turnstile) gave no token. */
  spamCheck: string
}

export const CANVAS_FORM_MESSAGES: CanvasFormMessages = {
  connection: 'Your message was not sent. Check your connection and try again. Your answers are still here.',
  notLive: 'This form is not live yet. Publish the page, then try again.',
  spamCheck: 'The spam check did not finish. Try again in a moment.',
}

export type UseCanvasFormOptions = {
  /** The form's id in the forms collection. Null for a form on a page that is not published yet. */
  formId: string | number | null
  /** Every field of the form, in order. */
  fields: readonly FormRendererField[]
  settings?: FormRendererSettings
  /** The builder's canvas: nothing is sent. */
  preview?: boolean
  /** Answers kept outside the form. Without them the form keeps its own. */
  values?: FormInputValues
  /** Called for every change of an answer. With `values`, store the answer here. */
  onValueChange?: (name: string, value: FormInputValue) => void
  /** Where the submission goes. Default `/api/form-submissions`. */
  endpoint?: string
  /**
   * The Turnstile token, for a widget with a promise API (for example `getResponsePromise` of
   * `@marsidev/react-turnstile`). Without it, the token is the one the site set with `setSpamToken`.
   */
  getSpamToken?: () => Promise<string | null | undefined>
  /** Called when the spam check needs a new token (a token works once): reset the widget. `spamReset` changes too. */
  onSpamReset?: () => void
  messages?: Partial<CanvasFormMessages>
  /** A result that came back without JavaScript (the no-JavaScript route): the form starts sent or with its problems. */
  initialResult?: { status: 'sent' | 'error'; problems?: string[]; message?: string } | null
  /** Called after a submission is stored, before the confirmation shows or the redirect starts. */
  onSent?: (values: FormInputValues) => void
  /** For tests: the fetch that sends the submission. */
  fetch?: typeof fetch
}

/** The state of one running form. */
export type CanvasFormState = {
  preview: boolean
  formId: string | number | null
  fields: readonly FormRendererField[]
  settings: FormRendererSettings
  /** The `<form>` element (the honeypot is read from it). `<CanvasForm>` sets it; a site's own `<form>` takes it as `ref`. */
  formRef: RefObject<HTMLFormElement | null>
  /** The input id of a field (the first input of a group). Focus moves there when its answer is wrong. */
  fieldId: (name: string) => string
  values: FormInputValues
  errors: Record<string, string>
  /** The names of the fields the current answers hide. Do not render, check or send them. */
  hidden: ReadonlySet<string>
  /** Changes one answer. A field that shows an error is checked again; files are checked at once. */
  change: (name: string, value: FormInputValue) => void
  status: FormStatus
  submitting: boolean
  /** The problems or the message of a refused submission. */
  failure: FormFailure | null
  /** Checks the answers, then sends them. The `<form>`'s submit handler. */
  submit: (event?: FormEvent) => Promise<void>
  /** Back to an empty form after it was sent ("Send another"). Answers kept outside the form stay. */
  reset: () => void
  /** The Turnstile site key when the form uses it, else null. */
  siteKey: string | null
  setSpamToken: (token: string | null) => void
  /** Changes when the spam check needs a new token. Use it as the widget's `key`. */
  spamReset: number
  /** The submit button label from the form's settings. */
  submitLabel: string | null
  /** The confirmation message as plain text. */
  confirmationText: string
}

/** Milliseconds since `start` (a performance.now() time), or null without a start. */
const elapsedSince = (start: number | null) => (start === null ? null : Math.round(performance.now() - start))

/** The state of one running form: answers, checks, display conditions and the submission. */
export function useCanvasForm(options: UseCanvasFormOptions): CanvasFormState {
  const { formId, fields, preview = false } = options
  const settings = options.settings ?? {}
  const messages = { ...CANVAS_FORM_MESSAGES, ...options.messages }
  const idPrefix = useId()
  const formRef = useRef<HTMLFormElement | null>(null)
  const initial = preview ? null : options.initialResult
  const [own, setOwn] = useState<FormInputValues>(() => initialFormValues(fields))
  const values = options.values ?? own
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<FormStatus>(initial?.status ?? 'idle')
  const [failure, setFailure] = useState<FormFailure | null>(initial?.status === 'error' ? { problems: initial.problems ?? [], message: initial.message ?? '' } : null)
  const [token, setToken] = useState<string | null>(null)
  const [spamReset, setSpamReset] = useState(0)
  // When the form showed (performance.now()), for the minimum fill time.
  const shownAt = useRef<number | null>(null)
  const siteKey = preview ? null : settings.spamProtection?.turnstileSiteKey || null
  useEffect(() => {
    if (status === 'idle' && shownAt.current === null) shownAt.current = performance.now()
  }, [status])
  const fieldId = (name: string) => `${idPrefix}-${name}`
  const hidden = hiddenFormFields(fields, formConditionValues(values))
  const named = fields.filter((field): field is NamedFormField => isNamedFormField(field) && !hidden.has(field.name))

  function change(name: string, value: FormInputValue) {
    options.onValueChange?.(name, value)
    if (!options.values) setOwn((prev) => ({ ...prev, [name]: value }))
    const field = named.find((f) => f.name === name)
    // Typing never raises a new error: only a field that shows one is checked again. Files are
    // checked as soon as they are chosen, so a wrong type or size shows at once.
    if (field && (errors[name] || isFileList(value))) setErrors((prev) => ({ ...prev, [name]: formInputProblem(field, value) }))
  }

  function refuse(next: FormFailure) {
    setFailure(next)
    setStatus('error')
  }

  function askNewToken() {
    if (!siteKey) return
    setToken(null)
    setSpamReset((key) => key + 1)
    options.onSpamReset?.()
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if (preview || status === 'submitting') return
    const nextErrors: Record<string, string> = {}
    for (const field of named) {
      const error = formInputProblem(field, values[field.name])
      if (error) nextErrors[field.name] = error
    }
    setErrors(nextErrors)
    const firstInvalid = named.find((field) => nextErrors[field.name])
    if (firstInvalid) {
      document.getElementById(fieldId(firstInvalid.name))?.focus()
      return
    }
    if (formId === null) return refuse({ problems: [], message: messages.notLive })

    setStatus('submitting')
    setFailure(null)
    const spamToken = siteKey ? (options.getSpamToken ? await options.getSpamToken().catch(() => null) : token) : null
    if (siteKey && !spamToken) return refuse({ problems: [], message: messages.spamCheck })
    const honeypot = formRef.current?.elements.namedItem(HONEYPOT_NAME)
    const spam: FormSpamValues = {
      honeypot: honeypot && 'value' in honeypot && typeof honeypot.value === 'string' ? honeypot.value : '',
      elapsedMs: elapsedSince(shownAt.current),
      ...(spamToken ? { token: spamToken } : {}),
    }
    const { body, multipart } = formSubmissionBody({ formId, fields, values, hidden, spam })
    try {
      const response = await (options.fetch ?? fetch)(options.endpoint ?? '/api/form-submissions', {
        method: 'POST',
        ...(multipart ? {} : { headers: { 'Content-Type': 'application/json' } }),
        body,
      })
      if (!response.ok) {
        // A Turnstile token works once: the next try needs a new one.
        askNewToken()
        return refuse(await formRefusal(response, messages.connection))
      }
      options.onSent?.(values)
      // An A/B test with the goal "Send a form" counts it.
      formRef.current?.dispatchEvent(new CustomEvent(AB_FORM_EVENT, { bubbles: true }))
      // Only a path on this site or an http(s) address: a `javascript:` address would run.
      const redirect = settings.confirmationType === 'redirect' ? safeRedirectUrl(settings.redirect?.url) : null
      if (redirect) {
        window.location.assign(redirect)
        return
      }
      setStatus('sent')
    } catch {
      askNewToken()
      refuse({ problems: [], message: messages.connection })
    }
  }

  function reset() {
    setOwn(initialFormValues(fields))
    setErrors({})
    shownAt.current = null
    setToken(null)
    setFailure(null)
    setStatus('idle')
  }

  return {
    preview,
    formId,
    fields,
    settings,
    formRef,
    fieldId,
    values,
    errors,
    hidden,
    change,
    status,
    submitting: status === 'submitting',
    failure: status === 'error' ? failure : null,
    submit,
    reset,
    siteKey,
    setSpamToken: setToken,
    spamReset,
    submitLabel: settings.submitButtonLabel ?? null,
    confirmationText: richTextToPlain(settings.confirmationMessage),
  }
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

/** The form-wide looks the field blocks read: the part classes and a site's own look name (`variant`). */
export type FormLook = { parts: FormPartClasses; variant?: string }

const FormContext = createContext<CanvasFormState | null>(null)
const LookContext = createContext<FormLook>({ parts: {} })

/** The running form around a field block or a Submit button block, or null outside one. */
export function useCanvasFormContext(): CanvasFormState | null {
  return use(FormContext)
}

/** The form-wide looks: from the nearest `<CanvasForm>`, `<CanvasFormProvider>` or `<FormLookProvider>`. Empty parts without one. */
export function useFormLook(): FormLook {
  return use(LookContext)
}

/**
 * The form-wide looks for field blocks outside a running form: the form builder's page frame. A
 * server component may render it around `LayoutOutlet`. A running form provides the looks itself.
 */
export function FormLookProvider({ parts, variant, children }: FormLook & { children?: ReactNode }) {
  return <LookContext value={{ parts, variant }}>{children}</LookContext>
}

/** Gives a form state made with `useCanvasForm` to the field blocks inside, when the site renders its own `<form>`. */
export function CanvasFormProvider({ form, parts = {}, variant, children }: { form: CanvasFormState; parts?: FormPartClasses; variant?: string; children: ReactNode }) {
  return (
    <LookContext value={{ parts, variant }}>
      <FormContext value={form}>{children}</FormContext>
    </LookContext>
  )
}

// ---------------------------------------------------------------------------
// The form element
// ---------------------------------------------------------------------------

const subscribeNever = () => () => {}
/** False during the server render and hydration, true after. */
const useHydrated = () =>
  useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  )

/** Off screen, so people never see the honeypot. A site may pass its own class instead. */
const HONEYPOT_STYLE = { position: 'absolute', left: '-10000px', top: 'auto', width: '1px', height: '1px', overflow: 'hidden' } as const

export type CanvasFormProps = UseCanvasFormOptions & {
  /** The form-wide part classes the field blocks use (`formBlockView().parts`). */
  parts?: FormPartClasses
  /** A site's own look name, for its field views (for example "page" or "chat"). */
  variant?: string
  className?: string
  /**
   * More attributes for the `<form>` element: the canvas block attributes, an id, and for a form
   * that also works without JavaScript `method`, `action` and `encType`.
   */
  formProps?: Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit' | 'className'> & Record<string, unknown>
  /** What shows once the form has sent. Default: the confirmation message in an `<output>` box (a status for screen readers) that takes the focus. */
  renderSent?: (form: CanvasFormState) => ReactNode
  /** Classes of the default confirmation box. */
  sentClassName?: string
  /** Classes of the honeypot's box. Default: an inline style that puts it off screen. */
  honeypotClassName?: string
  /** The form's content: field blocks, layout blocks, the submit button. */
  children?: ReactNode
}

/**
 * The `<form>` element with the form's state, for the field blocks inside. A sent form shows the
 * confirmation instead. The form keeps the browser's own checks until it hydrates, so a form that
 * posts without JavaScript still checks required fields.
 */
export function CanvasForm({ parts, variant, className, formProps, renderSent, sentClassName, honeypotClassName, children, ...options }: CanvasFormProps) {
  const form = useCanvasForm(options)
  const hydrated = useHydrated()
  if (form.status === 'sent') {
    if (renderSent) {
      return (
        <CanvasFormProvider form={form} parts={parts} variant={variant}>
          {renderSent(form)}
        </CanvasFormProvider>
      )
    }
    return (
      <output
        className={sentClassName}
        tabIndex={-1}
        ref={(element) => {
          element?.focus({ preventScroll: true })
        }}
      >
        {form.confirmationText || 'Thank you. We will reply soon.'}
      </output>
    )
  }
  const { formRef, submit, submitting, preview } = form
  return (
    <CanvasFormProvider form={form} parts={parts} variant={variant}>
      <form {...formProps} ref={formRef} className={className} onSubmit={submit} noValidate={hydrated} aria-busy={submitting || undefined}>
        {children}
        {preview ? null : (
          <div className={honeypotClassName} style={honeypotClassName ? undefined : HONEYPOT_STYLE} aria-hidden="true">
            <label>
              Website
              <input type="text" name={HONEYPOT_NAME} tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </div>
        )}
      </form>
    </CanvasFormProvider>
  )
}

// ---------------------------------------------------------------------------
// Field blocks and the Submit button block
// ---------------------------------------------------------------------------

export type UseFormFieldInput = {
  block: { id: string; type: string }
  props: Record<string, unknown>
  /** The block's own classes (its box). */
  className?: string
  partAttributes?: PartAttributes
}

/** What one field block shows. */
export type FormFieldState = {
  /** False when the visitor's answers hide the field: render nothing. */
  shown: boolean
  /** True on the canvas and outside a running form: inputs take no clicks, nothing is sent. */
  preview: boolean
  field: FormRendererField
  /** The field's name; '' for a field without one (a message). */
  name: string
  /** The input id (in a preview `builder-<block id>`). */
  id: string
  value: FormInputValue | undefined
  error: string
  onChange: (value: FormInputValue) => void
  /** In a preview: the field's display conditions in words ("Shows when topic equals “sales”"), else null. */
  note: string | null
  /** The field's classes: its own, else the form's. */
  classes: FormFieldClasses
  /** The site's look name from the form or the frame. */
  variant?: string
}

const ignore = () => {}

/**
 * One field block: its answer, error and change handler inside a running form; its default
 * answer and its conditions note in a preview (the canvas, or no form around it).
 */
export function useFormField({ block, props, className, partAttributes }: UseFormFieldInput): FormFieldState {
  const form = useCanvasFormContext()
  const look = useFormLook()
  const field = { ...props, blockType: formFieldSlug(block.type) ?? 'text' } as FormRendererField
  const name = field.name || ''
  const base = { field, name, classes: formFieldClasses(className, partAttributes, look.parts), variant: look.variant, error: '', note: null as string | null, onChange: ignore }
  if (!form || form.preview) {
    const value = name ? (form?.values[name] ?? initialFormValues([field])[name]) : undefined
    return { ...base, shown: true, preview: true, id: `builder-${block.id}`, value, note: describeConditions(field) }
  }
  if (!name || field.blockType === 'message') return { ...base, shown: true, preview: false, id: `form-field-${block.id}`, value: undefined }
  if (form.hidden.has(name)) return { ...base, shown: false, preview: false, id: form.fieldId(name), value: undefined }
  return { ...base, shown: true, preview: false, id: form.fieldId(name), value: form.values[name], error: form.errors[name] ?? '', onChange: (value) => form.change(name, value) }
}

/** What the Submit button block shows. */
export type FormSubmitState = {
  /** The block's own label, else the form's submit button label, else null. */
  label: string | null
  submitting: boolean
  /** True on the canvas and outside a running form: the button sends nothing. */
  preview: boolean
  failure: FormFailure | null
  /** The Turnstile site key when the form uses it: render the widget. */
  siteKey: string | null
  setSpamToken: (token: string | null) => void
  /** Use it as the widget's `key`, so it asks for a new token after a refused submission. */
  spamReset: number
  /** The form-wide button classes. */
  buttonClassName?: string
}

/** The Submit button block. `label` is the block's own label (empty: the form's). */
export function useFormSubmit(label?: unknown): FormSubmitState {
  const form = useCanvasFormContext()
  const look = useFormLook()
  return {
    label: (typeof label === 'string' && label.trim()) || form?.submitLabel || null,
    submitting: form?.submitting ?? false,
    preview: !form || form.preview,
    failure: form?.failure ?? null,
    siteKey: form?.siteKey ?? null,
    setSpamToken: form?.setSpamToken ?? ignore,
    spamReset: form?.spamReset ?? 0,
    buttonClassName: look.parts.button,
  }
}
