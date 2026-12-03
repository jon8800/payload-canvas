// The pure parts of a running form: answer values, checks, the request body and a refused
// submission's problems. No React: the hook in `CanvasForm.tsx` uses them, and so can a site's
// own code (a server render, a chat that keeps the answers). Client-safe.

import { CHECKBOXES_FIELD_TYPE, formAnswerProblem, formPicks, type FormAnswerField } from '../answers'
import type { FormFieldConditions, FormValue } from '../conditions'
import { filesProblem } from '../files'
import { FORM_SPAM_KEY, type FormSpamValues } from '../spamSettings'

/** A form field as the renderer reads it: a row of the forms collection, or a field block's props with its `blockType`. */
export type FormRendererField = Omit<FormAnswerField, 'options'> & {
  id?: string | null
  blockType: string
  name?: string | null
  label?: string | null
  required?: boolean | null
  defaultValue?: string | number | boolean | null
  placeholder?: string | null
  /** The plugin's width in percent, from before widths were classes (see `withStoredWidth`). */
  width?: number | null
  options?: Array<{ label: string; value: string }> | null
  /** Message: the rich text between the fields. */
  message?: unknown
  /** Consent: the rich text next to the box. */
  text?: unknown
  /** Help text under the field. */
  description?: string | null
  /** "hidden": the label is for screen readers only. */
  labelVisibility?: string | null
  /** Radio and checkboxes: list, inline, buttons or cards. */
  display?: string | null
  /** File: allowed types, the largest size in MB, several files and their most. */
  accept?: string | null
  maxSize?: number | null
  multiple?: boolean | null
  maxFiles?: number | null
  conditions?: FormFieldConditions | null
}

/** A field that takes an answer: it has a name. */
export type NamedFormField = FormRendererField & { name: string }

/** The form's settings the renderer reads: from the Form block (built on the page) or the saved form. */
export type FormRendererSettings = {
  title?: string | null
  submitButtonLabel?: string | null
  confirmationType?: 'message' | 'redirect' | null
  confirmationMessage?: unknown
  redirect?: { url?: string | null } | null
  /** `turnstileSiteKey` is set on read when the form shows Turnstile (see `spamProtectionField`). */
  spamProtection?: { turnstileSiteKey?: string | null } | null
}

/** A saved form as the site loads it. */
export type FormRendererDoc = FormRendererSettings & { id: string | number; fields?: FormRendererField[] | null }

/** An answer while the visitor fills in the form: text, a tick, the ticked options (checkboxes) or the chosen files. */
export type FormInputValue = string | boolean | string[] | File[]

export type FormInputValues = Record<string, FormInputValue>

/** A refused submission: the problems (one per field) or one message. */
export type FormFailure = { problems: string[]; message: string }

/** True for a list of files (a file field's answer). */
export function isFileList(value: unknown): value is File[] {
  return Array.isArray(value) && value.length > 0 && typeof File !== 'undefined' && value.every((item) => item instanceof File)
}

/** True for a field that takes an answer. A message field takes none. */
export const isNamedFormField = (field: FormRendererField): field is NamedFormField => Boolean(field.name) && field.blockType !== 'message'

/**
 * The values a form starts with: each field's default value. Checkboxes start with their default
 * picks (values joined by commas), a date with its day. File fields start empty.
 */
export function initialFormValues(fields: readonly FormRendererField[]): FormInputValues {
  const values: FormInputValues = {}
  for (const field of fields) {
    if (!field.name || field.blockType === 'file' || field.defaultValue === undefined || field.defaultValue === null) continue
    if (field.blockType === CHECKBOXES_FIELD_TYPE) values[field.name] = formPicks(String(field.defaultValue))
    else if (typeof field.defaultValue === 'boolean') values[field.name] = field.defaultValue
    else values[field.name] = field.blockType === 'date' ? String(field.defaultValue).slice(0, 10) : String(field.defaultValue)
  }
  return values
}

/** The text an answer sends: ticked options joined by ", ", file names joined by ", ", a tick as "true" or "false". */
export function formAnswerText(value: FormInputValue): string {
  if (!Array.isArray(value)) return String(value)
  return value.map((item) => (typeof item === 'string' ? item : item.name)).join(', ')
}

/** True for an answer that sends nothing: no text, nothing ticked, or no files. */
export const isEmptyFormAnswer = (value: FormInputValue | undefined): boolean => value === undefined || value === '' || (Array.isArray(value) && value.length === 0)

/**
 * The error text for one answer, or '' when it is fine. Files are checked by number, type and
 * size (`filesProblem`), every other answer by `formAnswerProblem`. The server runs the same checks.
 */
export function formInputProblem(field: NamedFormField, value: FormInputValue | undefined): string {
  if (isFileList(value)) return filesProblem(value.map((file) => ({ name: file.name, mimetype: file.type, size: file.size })), field)
  if (Array.isArray(value)) return formAnswerProblem(field, value.length === 0 ? '' : formAnswerText(value))
  return formAnswerProblem(field, value)
}

/** The answers as the display conditions read them (`hiddenFormFields`): lists as text. */
export function formConditionValues(values: FormInputValues): Record<string, FormValue> {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Array.isArray(value) ? formAnswerText(value) : value]))
}

function nodeText(node: unknown): string {
  const n = node as { text?: string; type?: string; children?: unknown[] }
  if (n.type === 'linebreak') return '\n'
  if (typeof n.text === 'string') return n.text
  return (n.children ?? []).map(nodeText).join('')
}

/** Plain text of a Lexical rich text value (a confirmation message), one paragraph per top-level node. */
export function richTextToPlain(value: unknown): string {
  if (typeof value === 'string') return value
  const root = (value as { root?: { children?: unknown[] } } | null)?.root
  if (!root?.children) return ''
  return root.children.map(nodeText).join('\n\n').trim()
}

/**
 * What a refused submission says: the problems of Payload's validation errors (one per field, from
 * `formSubmissionConditions` and `formFileUploads`), else its first message (a spam refusal, the
 * rate limit), else `fallback`. A 5xx or a non-error answer gives `fallback`.
 */
export async function formRefusal(response: Pick<Response, 'status' | 'json'>, fallback: string): Promise<FormFailure> {
  if (response.status < 400 || response.status >= 500) return { problems: [], message: fallback }
  type PayloadError = { message?: string; data?: { errors?: Array<{ message?: string }> } }
  const body = (await response.json().catch(() => null)) as { errors?: PayloadError[] } | null
  const problems = (body?.errors ?? []).flatMap((error) => (error.data?.errors ?? []).flatMap((e) => (e.message ? [e.message] : [])))
  return { problems: [...new Set(problems)], message: body?.errors?.[0]?.message || fallback }
}

export type FormSubmissionInput = {
  formId: string | number
  /** The form's fields. Only their answers are sent, in their order. */
  fields: readonly FormRendererField[]
  /** The answers by field name. Hidden and empty answers are left out, and so are names the form does not have. */
  values: FormInputValues
  /** The names of the fields the answers hide (`hiddenFormFields`). */
  hidden: ReadonlySet<string>
  spam: FormSpamValues
}

/**
 * The request body of a submission to the submissions collection: `{ form, submissionData, spam }`
 * as JSON. With files it is multipart form data: the JSON in `_payload` and one part per file,
 * named after its field. Hidden fields send nothing, also when the visitor typed in them before
 * they hid. Answers kept outside the form (a chat) may hold more names: only the form's fields go.
 */
export function formSubmissionBody(input: FormSubmissionInput): { body: string | FormData; multipart: boolean } {
  const sent = input.fields
    .filter(isNamedFormField)
    .flatMap((field): Array<[string, FormInputValue]> => {
      const value = input.values[field.name]
      return value === undefined || input.hidden.has(field.name) || isEmptyFormAnswer(value) ? [] : [[field.name, value]]
    })
  const submissionData = sent.map(([field, value]) => ({ field, value: formAnswerText(value) }))
  const json = JSON.stringify({ form: input.formId, submissionData, [FORM_SPAM_KEY]: input.spam })
  const files = sent.flatMap(([field, value]) => (isFileList(value) ? value.map((file) => [field, file] as const) : []))
  if (files.length === 0) return { body: json, multipart: false }
  const data = new FormData()
  data.append('_payload', json)
  for (const [field, file] of files) data.append(field, file)
  return { body: data, multipart: true }
}
