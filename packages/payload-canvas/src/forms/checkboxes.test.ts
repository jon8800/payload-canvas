import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Block } from 'payload'

import { CHECKBOXES_FIELD_TYPE, formAnswerProblem, formPicks } from './answers'
import { formFieldBlocks } from './blocks'
import { withFormConditions } from './conditions'
import { checkboxesFormField, moreFormFields } from './fieldConfigs'
import { withFormFieldSettings } from './fieldSettings'
import { applyFormConditions } from './submission'

type Loose = { type?: string; name?: string; label?: string; fields?: Loose[]; tabs?: Array<{ label: string; fields: Loose[] }>; validate?: (value: unknown) => unknown }

const names = (fields: readonly Loose[]): string[] => fields.flatMap((f) => (f.name ? [f.name] : f.fields ? names(f.fields) : []))

const options = [
  { label: 'Web', value: 'web' },
  { label: 'SEO', value: 'seo' },
  { label: 'Video', value: 'video' },
]

const field = (more: Record<string, unknown> = {}) => ({ blockType: CHECKBOXES_FIELD_TYPE, name: 'services', label: 'Services', options, ...more })

describe('formPicks', () => {
  it('reads a list or text joined by commas, without blanks or repeats', () => {
    assert.deepEqual(formPicks(['web', ' seo ', 'web']), ['web', 'seo'])
    assert.deepEqual(formPicks('web, seo,,video'), ['web', 'seo', 'video'])
    assert.deepEqual(formPicks(''), [])
    assert.deepEqual(formPicks(undefined), [])
  })
})

describe('the checkboxes field', () => {
  it('needs at least one pick when required, with its own message first', () => {
    assert.equal(formAnswerProblem(field({ required: true }), ''), 'Choose at least one option.')
    assert.equal(formAnswerProblem(field({ required: true, minPicks: 2 }), ''), 'Choose at least 2 options.')
    assert.equal(formAnswerProblem(field({ required: true, errorMessage: 'Pick a service.' }), ''), 'Pick a service.')
    assert.equal(formAnswerProblem(field(), ''), '', 'an optional field may stay empty')
  })

  it('checks the fewest and the most picks', () => {
    assert.equal(formAnswerProblem(field({ minPicks: 2 }), 'web'), 'Choose at least 2 options.')
    assert.equal(formAnswerProblem(field({ minPicks: 2 }), 'web, seo'), '')
    assert.equal(formAnswerProblem(field({ maxPicks: 2 }), 'web, seo, video'), 'Choose at most 2 options.')
    assert.equal(formAnswerProblem(field({ maxPicks: 1 }), 'web, seo'), 'Choose only one option.')
  })

  it('takes only option values, unless other answers are on', () => {
    assert.equal(formAnswerProblem(field(), 'web, branding'), 'Choose from the options.')
    assert.equal(formAnswerProblem(field({ allowOther: true }), 'web, branding'), '')
    assert.equal(formAnswerProblem(field({ options: [] }), 'anything'), '', 'a field without options takes any value')
  })

  it('is checked on the server like on the site', () => {
    const fields = [field({ required: true, maxPicks: 2 })]
    assert.deepEqual(applyFormConditions(fields, []).missing.map((f) => f.name), ['services'])
    assert.deepEqual(applyFormConditions(fields, [{ field: 'services', value: 'web, seo, video' }]).invalid.map((i) => i.message), ['Choose at most 2 options.'])
    assert.deepEqual(applyFormConditions(fields, [{ field: 'services', value: 'web, seo' }]).invalid, [])
  })

  it('is one of the extra field types, with its settings and parts', () => {
    assert.equal(moreFormFields.checkboxes, checkboxesFormField)
    const block = withFormFieldSettings(withFormConditions(checkboxesFormField))
    assert.deepEqual(names(block.fields as Loose[]), [
      'name',
      'label',
      'description',
      'width',
      'defaultValue',
      'options',
      'required',
      'minPicks',
      'maxPicks',
      'allowOther',
      'labelVisibility',
      'display',
      'errorMessage',
      'cssClass',
      'partClasses',
      'conditions',
    ])
    const [def] = formFieldBlocks([block])
    assert.equal(def!.type, 'formCheckboxes')
    assert.equal(def!.label, 'Checkboxes')
    assert.deepEqual(Object.keys(def!.parts ?? {}), ['label', 'options', 'help', 'error'])
    const [tabs] = def!.fields as unknown as Loose[]
    assert.deepEqual(names(tabs!.tabs!.find((t) => t.label === 'Validation')!.fields), ['required', 'minPicks', 'maxPicks', 'allowOther', 'errorMessage'])
  })

  it('refuses an option value with a comma', () => {
    const optionsField = (checkboxesFormField.fields as Loose[]).find((f) => f.name === 'options')!
    const value = optionsField.fields![0]!.fields!.find((f) => f.name === 'value')!
    assert.equal(value.validate!('web'), true)
    assert.match(String(value.validate!('web, seo')), /comma/)
  })
})

describe('the field helpers take the form-builder types without a cast', () => {
  // As `fields` from `@payloadcms/plugin-form-builder` types its blocks.
  const formFields: { [key: string]: ((arg?: unknown) => Block) | Block } = {
    text: { slug: 'text', fields: [{ name: 'name', type: 'text' }] },
    upload: () => ({ slug: 'upload', fields: [] }),
  }

  it('accepts a block typed as a block or a function and returns a Block', () => {
    const text: Block = withFormFieldSettings(withFormConditions(formFields.text!))
    assert.equal(text.slug, 'text')
    assert.ok(names(text.fields as Loose[]).includes('conditions'))
  })

  it('refuses a block that is a function, with a clear message', () => {
    assert.throws(() => withFormConditions(formFields.upload!), /Call it first/)
    assert.throws(() => withFormFieldSettings(formFields.upload!), /withFormFieldSettings/)
  })
})
