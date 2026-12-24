// The files `payload-canvas init` writes for forms on pages: the look of the form, for the site to
// change. The running form (answers, checks, sending) comes from `payload-canvas/forms/react`.

/** The field types that work without more code, as options of the form plugin. */
const FIELD_TYPES = ['text', 'email', 'textarea', 'number', 'date', 'select', 'radio', 'checkbox', 'message']

export const formPluginCall = (): string => `formBuilderPlugin({
  // Country and state lists need code of your own; payment needs a payment service.
  fields: { ${['date', 'radio'].map((name) => `${name}: true`).join(', ')}, ${['country', 'state', 'payment'].map((name) => `${name}: false`).join(', ')} },
  // Hidden fields are never required, and wrong formats are refused on the server too.
  formSubmissionOverrides: { hooks: { beforeValidate: [formSubmissionConditions()] } },
})`

/** Joined at run time: the package build would take the lines for imports of its own. */
const FORMS = './forms'
const LAZY = './forms-lazy'

export const formComponents = (): string => `'use client'

// How forms look on this site. Change it freely: the classes in LOOK are the defaults, and editors
// can restyle each form in the builder's Styles panel.
import { FORM_SLOT } from 'payload-canvas/forms'
import {
  CanvasForm,
  formBlockView,
  isLabelShown,
  partAttributesOf,
  richTextToPlain,
  useFormField,
  useFormSubmit,
  type UseFormFieldInput,
} from 'payload-canvas/forms/react'
import type { BlockComponentProps } from 'payload-canvas/react'

const LOOK = {
  form: 'flex flex-wrap gap-x-4 gap-y-5',
  field: 'flex w-full min-w-0 flex-col gap-2',
  label: 'text-sm font-medium text-foreground',
  input:
    'block min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground outline-none ' +
    'focus-visible:ring-2 focus-visible:ring-primary aria-invalid:border-red-600',
  help: 'text-sm text-muted-foreground',
  error: 'text-sm text-red-700',
  choice: 'flex items-start gap-3 text-base',
  button:
    'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-6 text-base font-medium text-primary-foreground ' +
    'outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60',
  note: 'w-full rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground',
}

const INPUT_TYPES: Record<string, string> = { email: 'email', number: 'number', date: 'date' }

type FieldProps = UseFormFieldInput & { attributes?: Record<string, string> }

function Field({ attributes, ...input }: FieldProps) {
  const { shown, preview, field, id, value, error, onChange, note, classes } = useFormField(input)
  if (!shown) return null
  const box = classes.box ?? LOOK.field
  if (field.blockType === 'message') {
    return (
      <div {...attributes} className={box}>
        <p>{richTextToPlain(field.message)}</p>
      </div>
    )
  }
  const text = typeof value === 'string' ? value : ''
  const described = [field.description ? \`\${id}-help\` : '', error ? \`\${id}-error\` : ''].filter(Boolean).join(' ') || undefined
  const common = {
    id,
    // The builder's canvas takes no clicks in the input: a click selects the field.
    name: preview ? undefined : (field.name ?? undefined),
    tabIndex: preview ? -1 : undefined,
    required: field.required ?? undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': described,
  }
  const inputClass = \`\${classes.input ?? LOOK.input}\${preview ? ' pointer-events-none' : ''}\`
  const label = (
    <>
      {field.label || field.name}
      {field.required ? <span aria-hidden="true"> *</span> : null}
    </>
  )
  const after = (
    <>
      {field.description ? (
        <p id={\`\${id}-help\`} className={classes.help ?? LOOK.help}>
          {field.description}
        </p>
      ) : null}
      {error ? (
        <p id={\`\${id}-error\`} className={classes.error ?? LOOK.error}>
          {error}
        </p>
      ) : null}
      {note ? <p className={LOOK.help}>{note}</p> : null}
    </>
  )
  if (field.blockType === 'checkbox') {
    return (
      <div {...attributes} className={box}>
        <label className={classes.options ?? LOOK.choice}>
          <input {...common} type="checkbox" className="mt-1 size-5 accent-primary" checked={value === true} readOnly={preview} onChange={(event) => onChange(event.target.checked)} />
          <span>{label}</span>
        </label>
        {after}
      </div>
    )
  }
  if (field.blockType === 'radio') {
    return (
      <fieldset {...attributes} className={box}>
        <legend className={classes.label ?? LOOK.label}>{label}</legend>
        {field.options?.map((option, index) => (
          <label key={option.value} className={classes.options ?? LOOK.choice}>
            <input {...common} id={index === 0 ? id : \`\${id}-\${index}\`} type="radio" className="mt-1 size-5 accent-primary" value={option.value} checked={text === option.value} readOnly={preview} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
        {after}
      </fieldset>
    )
  }
  return (
    <div {...attributes} className={box}>
      <label htmlFor={id} className={isLabelShown(field) ? (classes.label ?? LOOK.label) : 'sr-only'}>
        {label}
      </label>
      {field.blockType === 'textarea' ? (
        <textarea {...common} rows={5} className={inputClass} placeholder={field.placeholder || undefined} value={text} readOnly={preview} onChange={(event) => onChange(event.target.value)} />
      ) : field.blockType === 'select' ? (
        <select {...common} className={inputClass} value={text} onChange={(event) => onChange(event.target.value)}>
          <option value="">{field.placeholder || 'Choose…'}</option>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input {...common} type={INPUT_TYPES[field.blockType] ?? 'text'} className={inputClass} placeholder={field.placeholder || undefined} value={text} readOnly={preview} onChange={(event) => onChange(event.target.value)} />
      )}
      {after}
    </div>
  )
}

function Submit({ label, className, attributes, buttonClassName }: { label?: unknown; className?: string; attributes?: Record<string, string>; buttonClassName?: string }) {
  const submit = useFormSubmit(label)
  return (
    <div {...attributes} className={className ?? LOOK.field}>
      {submit.failure ? (
        <div role="alert" className={LOOK.error}>
          {submit.failure.problems.length > 0 ? submit.failure.problems.map((problem) => <p key={problem}>{problem}</p>) : <p>{submit.failure.message}</p>}
        </div>
      ) : null}
      <div>
        <button type={submit.preview ? 'button' : 'submit'} disabled={submit.submitting} className={buttonClassName ?? submit.buttonClassName ?? LOOK.button}>
          {submit.label ?? 'Send'}
        </button>
      </div>
    </div>
  )
}

/** A field block of the builder. */
export function FormField({ block, props, className, attributes, partAttributes }: BlockComponentProps) {
  return <Field block={block} props={props} className={className} attributes={attributes} partAttributes={partAttributes} />
}

/** The Submit button block. */
export function FormSubmit({ props, className, attributes, partAttributes }: BlockComponentProps) {
  return <Submit label={props.label} className={className} attributes={attributes} buttonClassName={partAttributes?.button?.className} />
}

/** The Form block: a form built on the page, or a saved one. */
export function Form({ block, props, className, attributes, partAttributes, slots, mode }: BlockComponentProps) {
  const canvas = mode === 'canvas'
  const view = formBlockView({ block, props, partAttributes })
  if (view.needsForm) {
    return canvas ? (
      <div {...attributes} className={className}>
        <p className={LOOK.note}>Choose a saved form in the block settings, or build the fields here.</p>
      </div>
    ) : null
  }
  return (
    <CanvasForm
      formId={view.formId}
      fields={view.fields}
      settings={view.settings}
      preview={canvas}
      parts={view.parts}
      className={className ?? LOOK.form}
      honeypotClassName="absolute -left-[10000px] top-auto size-px overflow-hidden"
      formProps={attributes}
      renderSent={(form) => (
        <p {...attributes} className={className} role="status">
          {form.confirmationText || 'Thank you. We will reply soon.'}
        </p>
      )}
    >
      {view.savedFieldBlocks
        ? view.savedFieldBlocks.map((field) => <Field key={field.id} block={field} props={field.props ?? {}} className={field.className} partAttributes={partAttributesOf(field)} />)
        : slots[FORM_SLOT]}
      {view.hasSubmit && !view.savedFieldBlocks ? null : <Submit />}
    </CanvasForm>
  )
}
`

export const formLoader = (): string => `'use client'

// The code of the forms loads only on pages that show one.
import dynamic from 'next/dynamic'
import { lazyBlock } from 'payload-canvas/react'

const load = () => import('${FORMS}')

export const Form = lazyBlock(dynamic(() => load().then((module) => module.Form)))
export const FormField = lazyBlock(dynamic(() => load().then((module) => module.FormField)))
export const FormSubmit = lazyBlock(dynamic(() => load().then((module) => module.FormSubmit)))
`

export const blockComponents = (): string => `import { FORM_BLOCK, FORM_SUBMIT_BLOCK, formFieldType } from 'payload-canvas/forms'
import type { BlockComponents } from 'payload-canvas/react'

import { Form, FormField, FormSubmit } from '${LAZY}'

/** The components of this site's own blocks, for the pages and the builder's canvas. */
export const blockComponents: BlockComponents = {
  [FORM_BLOCK]: Form,
  [FORM_SUBMIT_BLOCK]: FormSubmit,
  // One for each field type of formBuilderPlugin().
  ...Object.fromEntries([${FIELD_TYPES.map((name) => `'${name}'`).join(', ')}].map((name) => [formFieldType(name), FormField])),
}
`

/** The canvas's client part: with components of the site, the canvas needs them in the browser. */
export const canvasClient = (components: string): string => `'use client'

import { BuilderCanvas, type BuilderCanvasProps } from 'payload-canvas/react/canvas'

import { blockComponents } from '${components}'

export function CanvasClient({ server }: Pick<BuilderCanvasProps, 'server'>) {
  return <BuilderCanvas components={blockComponents} server={server} />
}
`
