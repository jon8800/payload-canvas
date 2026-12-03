// The parts of a form-builder form: one field (label, input, description, error) and the submit
// button. The site's Form block and the form builder's canvas preview (FormFieldBlock, FormFrame)
// render with these, so the builder shows exactly what the site shows. No hooks and no 'use
// client': server and client components can both use them (the dropdown and the file drop zone
// are client components of their own).
//
// Field settings (payload-canvas `withFormFieldSettings`): `labelVisibility: 'hidden'` keeps the
// label for screen readers only, `description` shows under the input, radio and checkboxes
// `display` is list, inline, buttons or cards, and a file field takes several files when
// `multiple` is on. The values, checks and types come from `payload-canvas/forms/react`.
//
// Looks come from the builder's Styles panel: `classes` holds the field's own classes (its box, its
// width too) and the classes of its parts (label, input, help text, error, options). A part without
// classes uses the form's classes for it, else the defaults in formClasses.ts. A field saved before
// widths were classes still has the plugin's `width`: it draws with the same width classes until
// the builder saves the field again (`withStoredWidth`).
import type { ReactNode } from 'react'
import { renderRichText } from 'payload-canvas/react'
import { BUILDER_CSS_CLASS } from 'payload-canvas/blocks'
import { formPicks, isLabelShown, radioDisplay, withStoredWidth } from 'payload-canvas/forms'
import {
  isFileList,
  richTextToPlain,
  type FormFieldClasses,
  type FormInputValue,
  type FormInputValues,
  type FormRendererDoc,
  type FormRendererField,
  type FormRendererSettings,
  type NamedFormField,
} from 'payload-canvas/forms/react'
import { resolveLink } from '@/lib/links'
import { FileDropZone } from './FileDropZone'
import { FormSelect } from './FormSelect'
import { formClasses, join } from './formClasses'

export { join } from './formClasses'

export type FormField = FormRendererField
export type FormSettings = FormRendererSettings
export type FormDoc = FormRendererDoc
export type FieldClasses = FormFieldClasses
export type NamedField = NamedFormField
/** Text, a tick (checkbox, consent), the ticked options (checkboxes) or the chosen files. */
export type Value = FormInputValue
export type Values = FormInputValues

/** Input types of the one-line fields. */
const TEXT_TYPES: Record<string, { type: string; autoComplete?: string; inputMode?: 'decimal' | 'tel' | 'url' | 'email' }> = {
  email: { type: 'email', autoComplete: 'email', inputMode: 'email' },
  number: { type: 'number', inputMode: 'decimal' },
  phone: { type: 'tel', autoComplete: 'tel', inputMode: 'tel' },
  url: { type: 'url', autoComplete: 'url', inputMode: 'url' },
  date: { type: 'date' },
}

/** The box, the option label and the radio input of each radio display. */
const RADIO_LAYOUTS = {
  list: { box: formClasses.radioList, option: formClasses.radioRow, input: formClasses.radio },
  inline: { box: formClasses.radioInline, option: formClasses.radioRow, input: formClasses.radio },
  // The input stays in the page for the keyboard and screen readers; the pill shows its state.
  buttons: { box: formClasses.radioButtons, option: formClasses.radioButton, input: formClasses.srOnly },
  cards: { box: formClasses.radioCards, option: formClasses.radioCard, input: formClasses.radio },
} as const

type InputProps = {
  field: NamedField
  id: string
  value: Value | undefined
  error: string
  onChange: (value: Value) => void
  /** The ids of the description and the error, for `aria-describedby`. */
  describedBy?: string
  /** The builder's preview: the input shows but takes no clicks or focus, so a click selects the field. */
  preview?: boolean
  /** The id of the element that labels the input (a consent box's text). */
  labelledBy?: string
  classes: FieldClasses
}

function FieldInput({ field, id, value, error, onChange, describedBy, preview, labelledBy, classes }: InputProps): ReactNode {
  const common = {
    id,
    // The builder's preview sends nothing, so its inputs need no name. With a name, the canvas
    // showed a radio field's default as not ticked.
    name: preview ? undefined : field.name,
    required: field.required ?? undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-labelledby': labelledBy,
    ...(preview ? { tabIndex: -1, readOnly: true } : {}),
  }
  const previewClass = preview ? formClasses.previewInput : ''
  const text = typeof value === 'string' ? value : ''
  const placeholder = field.placeholder || undefined
  const inputClass = classes.input ?? formClasses.input
  switch (field.blockType) {
    case 'textarea':
      return (
        <textarea
          {...common}
          rows={5}
          placeholder={placeholder}
          className={join(inputClass, formClasses.textarea, previewClass)}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'select':
      return (
        <FormSelect
          id={id}
          name={field.name}
          value={text}
          options={field.options ?? []}
          placeholder={placeholder}
          required={field.required ?? undefined}
          invalid={Boolean(error)}
          describedBy={describedBy}
          preview={preview}
          className={inputClass}
          onChange={preview ? undefined : onChange}
        />
      )
    case 'checkbox':
    case 'consent':
      return (
        <input
          {...common}
          type="checkbox"
          className={join(formClasses.checkbox, previewClass)}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      )
    case 'checkboxes': {
      const layout = RADIO_LAYOUTS[radioDisplay(field.display)]
      const picked = Array.isArray(value) && !isFileList(value) ? value : formPicks(text)
      return (
        <div className={layout.box}>
          {field.options?.map((option, index) => (
            <label key={option.value} className={join(classes.options ?? layout.option, previewClass)}>
              <input
                {...common}
                // The first box has the field's id, so an error moves the focus to it. A box is never required on its own.
                id={index === 0 ? id : `${id}-${index}`}
                required={undefined}
                type="checkbox"
                value={option.value}
                className={layout.input === formClasses.radio ? formClasses.checkbox : layout.input}
                checked={picked.includes(option.value)}
                onChange={(e) => onChange(e.target.checked ? [...picked, option.value] : picked.filter((choice) => choice !== option.value))}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      )
    }
    case 'radio': {
      const layout = RADIO_LAYOUTS[radioDisplay(field.display)]
      return (
        <div className={layout.box}>
          {field.options?.map((option, index) => (
            <label key={option.value} className={join(classes.options ?? layout.option, previewClass)}>
              <input
                {...common}
                // The first button has the field's id, so an error moves the focus to it.
                id={index === 0 ? id : `${id}-${index}`}
                type="radio"
                value={option.value}
                className={layout.input}
                checked={text === option.value}
                onChange={() => onChange(option.value)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      )
    }
    case 'file':
      return (
        <FileDropZone
          id={id}
          name={field.name}
          files={isFileList(value) ? value : []}
          accept={field.accept}
          maxSize={field.maxSize}
          multiple={field.multiple}
          maxFiles={field.maxFiles}
          required={field.required ?? undefined}
          invalid={Boolean(error)}
          describedBy={describedBy}
          preview={preview}
          onChange={preview ? undefined : onChange}
        />
      )
    case 'hidden':
      return <input type="hidden" name={field.name} value={text} />
    default: {
      const kind = TEXT_TYPES[field.blockType] ?? { type: 'text', autoComplete: field.name === 'name' ? 'name' : undefined }
      return (
        <input
          {...common}
          type={kind.type}
          autoComplete={kind.autoComplete}
          inputMode={kind.inputMode}
          placeholder={placeholder}
          className={join(inputClass, previewClass)}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    }
  }
}

type FieldViewProps = {
  field: FormField
  id?: string
  value?: Value
  error?: string
  onChange?: (value: Value) => void
  /** Spread on the field's root element (the builder's canvas puts its block attributes here). */
  attributes?: Record<string, string>
  preview?: boolean
  /** Shown under the field in the builder's preview, e.g. its display conditions. */
  note?: ReactNode
  /** The field's own classes and its parts' classes (the Styles panel). */
  classes?: FieldClasses
}

const ignore = () => {}

const NO_CLASSES: FieldClasses = {}

/** The label text with "(optional)" for a field that is not required. */
function LabelText({ field }: { field: FormField }) {
  return (
    <>
      {field.label}
      {field.required ? null : <span className={formClasses.optional}> (optional)</span>}
    </>
  )
}

/** One field of the form: a message, or a label with its input, description and error. */
export function FormFieldView({ field, id, value, error = '', onChange = ignore, attributes, preview, note, classes = NO_CLASSES }: FieldViewProps) {
  // The field's box: its own classes, with an old stored width as classes (marked for the
  // generated CSS, which has the width classes wherever form fields are).
  const own = withStoredWidth(classes.box, field.width)
  const box = (className: string) => join(className, own, own !== (classes.box?.trim() ?? '') && BUILDER_CSS_CLASS)
  const noteText = note ? <p className={formClasses.note}>{note}</p> : null
  if (field.blockType === 'message') {
    return (
      <div {...attributes} className={box(formClasses.message)}>
        <p className={formClasses.messageText}>{richTextToPlain(field.message)}</p>
        {noteText}
      </div>
    )
  }
  const name = field.name || ''
  const inputId = id ?? `form-field-${name}`
  const named = { ...field, name } as NamedField
  const description = field.description?.trim()
  const descriptionId = `${inputId}-description`
  const errorId = `${inputId}-error`
  const describedBy = join(description && descriptionId, error && errorId) || undefined
  const descriptionText = description ? (
    <p id={descriptionId} className={classes.help ?? formClasses.hint}>
      {description}
    </p>
  ) : null
  const errorText = error ? (
    <p id={errorId} className={classes.error ?? formClasses.fieldError}>
      {error}
    </p>
  ) : null
  const hiddenLabel = isLabelShown(field) ? undefined : formClasses.srOnly
  if (field.blockType === 'hidden') {
    // Visitors never see it; the builder's preview shows what it sends.
    if (!preview) return <FieldInput field={named} id={inputId} value={value} error="" onChange={onChange} classes={classes} />
    return (
      <div {...attributes} className={formClasses.field}>
        <p className={formClasses.hiddenPreview}>
          Hidden field <code>{name}</code>
          {typeof value === 'string' && value ? ` sends “${value}”` : ''}
        </p>
        {noteText}
      </div>
    )
  }
  if (field.blockType === 'consent') {
    // The text may hold links, so it labels the box instead of wrapping it.
    const textId = `${inputId}-text`
    return (
      <div {...attributes} className={box(formClasses.field)}>
        <div className={formClasses.checkboxRow}>
          <FieldInput field={named} id={inputId} value={value} error={error} onChange={onChange} describedBy={describedBy} preview={preview} labelledBy={textId} classes={classes} />
          <div id={textId} className={join(formClasses.consentText, classes.label)}>
            {field.text ? renderRichText(field.text, resolveLink) : field.label}
          </div>
        </div>
        {descriptionText}
        {errorText}
        {noteText}
      </div>
    )
  }
  const input = <FieldInput field={named} id={inputId} value={value} error={error} onChange={onChange} describedBy={describedBy} preview={preview} classes={classes} />
  if (field.blockType === 'radio' || field.blockType === 'checkboxes') {
    return (
      <fieldset {...attributes} className={box(formClasses.radioGroup)}>
        {field.label ? (
          <legend className={join(classes.label ?? formClasses.legend, hiddenLabel)}>
            <LabelText field={field} />
          </legend>
        ) : null}
        {input}
        {descriptionText}
        {errorText}
        {noteText}
      </fieldset>
    )
  }
  if (field.blockType === 'checkbox') {
    return (
      <div {...attributes} className={box(formClasses.field)}>
        <label className={formClasses.checkboxRow}>
          {input}
          <span className={classes.label}>{field.label}</span>
        </label>
        {descriptionText}
        {errorText}
        {noteText}
      </div>
    )
  }
  return (
    <div {...attributes} className={box(formClasses.field)}>
      {field.label ? (
        <label htmlFor={inputId} className={join(classes.label ?? formClasses.label, hiddenLabel)}>
          <LabelText field={field} />
        </label>
      ) : null}
      {input}
      {descriptionText}
      {errorText}
      {noteText}
    </div>
  )
}

function Spinner() {
  return (
    <svg className={formClasses.spinner} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/** The form's submit button. `className`: its classes (the Styles panel), else the default look. */
export function SubmitButton({
  label,
  submitting = false,
  preview,
  className,
}: {
  label?: string | null
  submitting?: boolean
  preview?: boolean
  className?: string
}) {
  return (
    <button type={preview ? 'button' : 'submit'} className={className ?? formClasses.submit} disabled={submitting} tabIndex={preview ? -1 : undefined}>
      {submitting ? <Spinner /> : null}
      {submitting ? 'Sending…' : label || 'Submit'}
    </button>
  )
}
