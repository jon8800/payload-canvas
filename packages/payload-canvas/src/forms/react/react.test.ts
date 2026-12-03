import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { FORM_SPAM_KEY, HONEYPOT_NAME } from '../spamSettings'
import { CanvasForm, FormLookProvider, useCanvasForm, useFormField, useFormSubmit, type CanvasFormState, type FormFieldState, type FormSubmitState, type UseCanvasFormOptions } from './CanvasForm'
import { formBlockView, formFieldClasses, formPartClasses, partAttributesOf } from './formBlock'
import {
  formAnswerText,
  formConditionValues,
  formInputProblem,
  formRefusal,
  formSubmissionBody,
  initialFormValues,
  isEmptyFormAnswer,
  richTextToPlain,
  type FormRendererField,
} from './values'

const fields: FormRendererField[] = [
  { blockType: 'text', name: 'name', label: 'Name', required: true },
  { blockType: 'select', name: 'topic', label: 'Topic', options: [{ label: 'Sales', value: 'sales' }, { label: 'Help', value: 'help' }] },
  { blockType: 'text', name: 'company', label: 'Company', conditions: { rules: [{ field: 'topic', operator: 'equals', value: 'sales' }] } },
  { blockType: 'checkboxes', name: 'services', label: 'Services', defaultValue: 'web, seo', options: [{ label: 'Web', value: 'web' }, { label: 'SEO', value: 'seo' }] },
  { blockType: 'checkbox', name: 'news', label: 'News', defaultValue: true },
  { blockType: 'date', name: 'day', label: 'Day', defaultValue: '2026-12-03T00:00:00.000Z' },
  { blockType: 'message', message: {} },
]

describe('form values', () => {
  it('starts each field with its default: picks as a list, a date as its day', () => {
    assert.deepEqual(initialFormValues(fields), { services: ['web', 'seo'], news: true, day: '2026-12-03' })
  })

  it('turns answers into text and knows an empty answer', () => {
    assert.equal(formAnswerText(['web', 'seo']), 'web, seo')
    assert.equal(formAnswerText(true), 'true')
    assert.equal(formAnswerText([new File(['x'], 'cv.pdf')]), 'cv.pdf')
    assert.equal(isEmptyFormAnswer(''), true)
    assert.equal(isEmptyFormAnswer([]), true)
    assert.equal(isEmptyFormAnswer(false), false)
    assert.deepEqual(formConditionValues({ services: ['web', 'seo'], news: true }), { services: 'web, seo', news: true })
  })

  it('checks answers with the same messages as the server', () => {
    assert.equal(formInputProblem({ blockType: 'text', name: 'name', label: 'Name', required: true }, undefined), 'Enter your name.')
    assert.equal(formInputProblem({ blockType: 'checkboxes', name: 's', label: 'S', required: true }, []), 'Choose at least one option.')
    assert.equal(formInputProblem({ blockType: 'checkboxes', name: 's', label: 'S', maxPicks: 1 }, ['a', 'b']), 'Choose only one option.')
    const file = { blockType: 'file', name: 'cv', label: 'CV', accept: 'application/pdf', maxSize: 1 }
    assert.equal(formInputProblem(file, [new File(['x'], 'cv.pdf', { type: 'application/pdf' })]), '')
    assert.match(formInputProblem(file, [new File(['x'], 'cv.exe', { type: 'application/x-msdownload' })]), /.+/)
  })

  it('reads plain text from rich text', () => {
    assert.equal(richTextToPlain({ root: { children: [{ children: [{ text: 'Thanks.' }] }, { children: [{ text: 'Bye' }, { type: 'linebreak' }, { text: 'now' }] }] } }), 'Thanks.\n\nBye\nnow')
    assert.equal(richTextToPlain('Plain'), 'Plain')
    assert.equal(richTextToPlain(null), '')
  })

  it('reads the problems of a refused submission', async () => {
    const refused = { status: 400, json: async () => ({ errors: [{ message: 'Invalid', data: { errors: [{ message: 'Name: Enter your name.' }, { message: 'Name: Enter your name.' }] } }] }) }
    assert.deepEqual(await formRefusal(refused, 'offline'), { problems: ['Name: Enter your name.'], message: 'Invalid' })
    assert.deepEqual(await formRefusal({ status: 429, json: async () => ({ errors: [{ message: 'Slow down' }] }) }, 'offline'), { problems: [], message: 'Slow down' })
    assert.deepEqual(await formRefusal({ status: 502, json: async () => null }, 'offline'), { problems: [], message: 'offline' })
  })

  it('sends only the form’s shown fields, in order, with the spam values', () => {
    const { body, multipart } = formSubmissionBody({
      formId: 7,
      fields,
      values: { company: 'Acme', name: 'Ada', services: ['web'], chatOnly: 'not a field', topic: '' },
      hidden: new Set(['company']),
      spam: { honeypot: '', elapsedMs: 4000 },
    })
    assert.equal(multipart, false)
    assert.deepEqual(JSON.parse(body as string), {
      form: 7,
      submissionData: [
        { field: 'name', value: 'Ada' },
        { field: 'services', value: 'web' },
      ],
      [FORM_SPAM_KEY]: { honeypot: '', elapsedMs: 4000 },
    })
  })

  it('sends files as multipart form data', () => {
    const file = new File(['x'], 'cv.pdf', { type: 'application/pdf' })
    const { body, multipart } = formSubmissionBody({ formId: 1, fields: [{ blockType: 'file', name: 'cv' }], values: { cv: [file] }, hidden: new Set(), spam: {} })
    assert.equal(multipart, true)
    const data = body as FormData
    assert.deepEqual(JSON.parse(String(data.get('_payload'))).submissionData, [{ field: 'cv', value: 'cv.pdf' }])
    assert.equal((data.get('cv') as File).name, 'cv.pdf')
  })
})

describe('formBlockView', () => {
  it('reads a form built on the page', () => {
    const view = formBlockView({
      block: { slots: { children: [child('a', 'formText', { name: 'name' }), { id: 's', type: 'stack', slots: { children: [child('b', 'formEmail', { name: 'email' })] } }, child('c', 'formSubmit', {})] } },
      props: { mode: 'build', submitButtonLabel: 'Go', form: { id: 4, spamProtection: { turnstileSiteKey: 'key' } } },
      partAttributes: { label: { className: 'text-sm' } },
      defaultParts: { label: 'font-bold', input: 'border' },
    })
    assert.equal(view.mode, 'build')
    assert.equal(view.formId, 4)
    assert.deepEqual(view.fields.map((f) => [f.id, f.blockType, f.name]), [['a', 'text', 'name'], ['b', 'email', 'email']])
    assert.equal(view.settings.submitButtonLabel, 'Go')
    assert.deepEqual(view.settings.spamProtection, { turnstileSiteKey: 'key' })
    assert.deepEqual(view.parts, { label: 'text-sm', input: 'border' })
    assert.equal(view.hasSubmit, true)
    assert.equal(view.savedFieldBlocks, null)
    assert.equal(view.needsForm, false)
  })

  it('reads a saved form, and asks for one when none is chosen', () => {
    const saved = formBlockView({ block: {}, props: { mode: 'saved', form: { id: 9, submitButtonLabel: 'Send', fields: [{ blockType: 'email', name: 'email', id: 'r1' }] } } })
    assert.equal(saved.mode, 'saved')
    assert.deepEqual(saved.savedFieldBlocks?.map((b) => b.type), ['formEmail'])
    assert.deepEqual(saved.fields.map((f) => f.name), ['email'])
    assert.equal(saved.settings.submitButtonLabel, 'Send')
    assert.equal(saved.hasSubmit, true)
    assert.equal(formBlockView({ block: {}, props: { mode: 'saved' } }).needsForm, true)
  })

  it('gives each field its own part classes over the form’s', () => {
    assert.deepEqual(formFieldClasses('w-1/2', { input: { className: 'border-2' }, options: { className: 'gap-2' } }, { input: 'border', label: 'font-bold' }), {
      box: 'w-1/2',
      label: 'font-bold',
      input: 'border-2',
      help: undefined,
      error: undefined,
      options: 'gap-2',
    })
    assert.deepEqual(partAttributesOf({ partClassName: { label: 'a' } }), { label: { className: 'a' } })
    assert.deepEqual(formPartClasses(undefined, { button: 'pill' }), { button: 'pill' })
  })
})

// ---------------------------------------------------------------------------
// The hook and the components, rendered on the server
// ---------------------------------------------------------------------------

function Probe({ options, onState }: { options: UseCanvasFormOptions; onState: (state: CanvasFormState) => void }) {
  onState(useCanvasForm(options))
  return null
}

/** Renders `useCanvasForm` once and hands its state out. */
function stateOf(options: UseCanvasFormOptions): CanvasFormState {
  let state: CanvasFormState | null = null
  renderToStaticMarkup(createElement(Probe, { options, onState: (next) => (state = next) }))
  return state!
}

const child = (id: string, type: string, props: Record<string, unknown>) => ({ id, type, props })
const render = (node: ReactNode) => renderToStaticMarkup(node as never)

type Call = { url: string; init: RequestInit }

function fakeFetch(status = 201, json: unknown = { doc: {} }) {
  const calls: Call[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return { ok: status < 400, status, json: async () => json } as Response
  }) as unknown as typeof fetch
  return { calls, fetchFn }
}

describe('useCanvasForm', () => {
  it('hides fields by the answers, also answers kept outside the form', () => {
    assert.deepEqual([...stateOf({ formId: 1, fields, values: { topic: 'help' } }).hidden], ['company'])
    assert.deepEqual([...stateOf({ formId: 1, fields, values: { topic: 'sales' } }).hidden], [])
    const own = stateOf({ formId: 1, fields })
    assert.deepEqual(own.values, initialFormValues(fields))
  })

  it('sends the shown answers with the spam values to the endpoint', async () => {
    const { calls, fetchFn } = fakeFetch()
    let sent: unknown = null
    const state = stateOf({ formId: 3, fields, values: { name: 'Ada', topic: 'help', company: 'Acme' }, fetch: fetchFn, endpoint: '/api/x', onSent: (values) => (sent = values) })
    await state.submit()
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.url, '/api/x')
    const body = JSON.parse(String(calls[0]!.init.body))
    assert.deepEqual(body.submissionData, [
      { field: 'name', value: 'Ada' },
      { field: 'topic', value: 'help' },
    ])
    assert.deepEqual(body[FORM_SPAM_KEY], { honeypot: '', elapsedMs: null })
    assert.deepEqual(sent, { name: 'Ada', topic: 'help', company: 'Acme' })
  })

  it('sends nothing in a preview or before the form is published', async () => {
    const { calls, fetchFn } = fakeFetch()
    await stateOf({ formId: 3, fields, values: { name: 'Ada' }, preview: true, fetch: fetchFn }).submit()
    await stateOf({ formId: null, fields, values: { name: 'Ada' }, fetch: fetchFn }).submit()
    assert.equal(calls.length, 0)
  })

  it('takes the Turnstile token from the site, and asks for a new one after a refusal', async () => {
    const settings = { spamProtection: { turnstileSiteKey: 'site' } }
    const refused = fakeFetch(400, { errors: [{ message: 'No' }] })
    let resets = 0
    const state = stateOf({ formId: 3, fields, settings, values: { name: 'Ada' }, fetch: refused.fetchFn, getSpamToken: async () => 'tok', onSpamReset: () => resets++ })
    assert.equal(state.siteKey, 'site')
    await state.submit()
    assert.equal(JSON.parse(String(refused.calls[0]!.init.body))[FORM_SPAM_KEY].token, 'tok')
    assert.equal(resets, 1)
    // Without a token nothing is sent.
    const none = fakeFetch()
    await stateOf({ formId: 3, fields, settings, values: { name: 'Ada' }, fetch: none.fetchFn, getSpamToken: async () => null }).submit()
    assert.equal(none.calls.length, 0)
    // No site key in a preview.
    assert.equal(stateOf({ formId: 3, fields, settings, preview: true }).siteKey, null)
  })

  it('starts with a result that came back without JavaScript', () => {
    const state = stateOf({ formId: 3, fields, initialResult: { status: 'error', problems: ['Name: Enter your name.'], message: 'No' } })
    assert.equal(state.status, 'error')
    assert.deepEqual(state.failure, { problems: ['Name: Enter your name.'], message: 'No' })
  })
})

function Field(props: { type: string; props: Record<string, unknown>; className?: string; onState: (state: FormFieldState) => void }) {
  const state = useFormField({ block: { id: 'b1', type: props.type }, props: props.props, className: props.className, partAttributes: { input: { className: 'own' } } })
  props.onState(state)
  return state.shown ? createElement('span', null, state.name) : null
}

function Submit({ onState }: { onState: (state: FormSubmitState) => void }) {
  onState(useFormSubmit(''))
  return null
}

describe('CanvasForm, useFormField and useFormSubmit', () => {
  const seen: { field: FormFieldState | null; submit: FormSubmitState | null } = { field: null, submit: null }
  const keep = {
    field: (state: FormFieldState) => (seen.field = state),
    submit: (state: FormSubmitState) => (seen.submit = state),
  }

  it('renders the form with its honeypot, and gives a field its answer and classes', () => {
    const html = render(
      createElement(
        CanvasForm,
        { formId: 1, fields, values: { name: 'Ada', topic: 'help' }, parts: { input: 'border', label: 'bold', button: 'pill' }, variant: 'chat', className: 'grid', formProps: { id: 'f' } },
        createElement(Field, { type: 'formText', props: { name: 'name' }, className: 'box', onState: keep.field }),
        createElement(Field, { type: 'formText', props: { name: 'company', conditions: fields[2]!.conditions }, onState: keep.field }),
        createElement(Submit, { onState: keep.submit }),
      ),
    )
    assert.match(html, /<form id="f" class="grid"/)
    assert.match(html, new RegExp(`name="${HONEYPOT_NAME}"`))
    assert.match(html, /<span>name<\/span>/)
    assert.doesNotMatch(html, /<span>company<\/span>/, 'a hidden field renders nothing')
    assert.equal(seen.submit!.preview, false)
    assert.equal(seen.submit!.buttonClassName, 'pill')
    assert.equal(seen.submit!.label, null)
  })

  it('shows a preview outside a running form, with the frame’s looks and the conditions note', () => {
    render(
      createElement(
        FormLookProvider,
        { parts: { input: 'frame-input', label: 'frame-label' }, variant: 'page' },
        createElement(Field, { type: 'formText', props: { name: 'company', defaultValue: 'Acme', conditions: fields[2]!.conditions }, onState: keep.field }),
      ),
    )
    const field = seen.field!
    assert.equal(field.preview, true)
    assert.equal(field.id, 'builder-b1')
    assert.equal(field.value, 'Acme')
    assert.equal(field.variant, 'page')
    assert.equal(field.classes.input, 'own')
    assert.equal(field.classes.label, 'frame-label')
    assert.match(field.note ?? '', /topic/)
  })

  it('puts no honeypot in a preview', () => {
    assert.doesNotMatch(render(createElement(CanvasForm, { formId: 1, fields, preview: true })), new RegExp(HONEYPOT_NAME))
  })
})
