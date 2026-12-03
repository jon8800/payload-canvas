import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ValidationError } from 'payload'

import { applyFormConditions, FORM_CHECKED_CONTEXT, formSubmissionConditions } from './submission'

/** The messages of a refused submission. */
const messagesOf = (error: unknown) => ((error as ValidationError).data as { errors: Array<{ message: string }> }).errors.map((e) => e.message)

const fields = [
  { blockType: 'select', name: 'topic', label: 'Topic', required: true },
  { blockType: 'text', name: 'company', label: 'Company', required: true, conditions: { rules: [{ field: 'topic', operator: 'equals' as const, value: 'sales' }] } },
  { blockType: 'checkbox', name: 'terms', label: 'Terms', required: true },
  { blockType: 'checkbox', name: 'news', label: 'Newsletter' },
  { blockType: 'email', name: 'newsEmail', label: 'Newsletter email', required: true, conditions: { rules: [{ field: 'news', operator: 'equals' as const, value: 'true' }] } },
  { blockType: 'message', message: {} },
]

describe('applyFormConditions', () => {
  it('skips the required check of a hidden field and drops its value', () => {
    const result = applyFormConditions(fields, [
      { field: 'topic', value: 'support' },
      { field: 'company', value: 'Acme' },
      { field: 'terms', value: 'true' },
      { field: 'news', value: 'false' },
    ])
    assert.deepEqual(result.missing, [])
    assert.deepEqual(
      result.rows.map((r) => r.field),
      ['topic', 'terms', 'news'],
    )
    assert.deepEqual([...result.hidden].toSorted(), ['company', 'newsEmail'])
  })

  it('reports shown required fields that are empty', () => {
    const result = applyFormConditions(fields, [
      { field: 'topic', value: 'sales' },
      { field: 'company', value: '  ' },
      { field: 'terms', value: 'false' },
      { field: 'news', value: 'true' },
    ])
    assert.deepEqual(
      result.missing.map((f) => f.name),
      ['company', 'terms', 'newsEmail'],
    )
  })

  it('keeps answers for names the form does not have', () => {
    const result = applyFormConditions(fields, [
      { field: 'topic', value: 'x' },
      { field: 'terms', value: 'true' },
      { field: 'extra', value: '1' },
    ])
    assert.deepEqual(
      result.rows.map((r) => r.field),
      ['topic', 'terms', 'extra'],
    )
  })

  it('accepts a form without fields', () => {
    assert.deepEqual(applyFormConditions(undefined, undefined), { rows: [], hidden: new Set(), missing: [], invalid: [] })
  })
})

describe('formSubmissionConditions', () => {
  const hook = formSubmissionConditions()
  const reads: unknown[] = []
  const req = {
    payload: {
      findByID: async (args: { collection: string; id: unknown }) => {
        reads.push(args)
        if (args.id === 404) throw new Error('Not found')
        return { id: args.id, fields }
      },
    },
  }
  const run = (data: Record<string, unknown>, operation = 'create') =>
    hook({ collection: { slug: 'form-submissions' }, data, operation, req, context: {} } as never)

  it('drops hidden answers on create', async () => {
    const data = await run({ form: 7, submissionData: [{ field: 'topic', value: 'support' }, { field: 'company', value: 'Acme' }, { field: 'terms', value: 'true' }] })
    assert.deepEqual((data as { submissionData: Array<{ field: string }> }).submissionData.map((r) => r.field), ['topic', 'terms'])
    assert.deepEqual(reads.at(-1), { collection: 'forms', id: 7, depth: 0, req, overrideAccess: true })
  })

  it('reads the form id from a populated form', async () => {
    await run({ form: { id: 8 }, submissionData: [{ field: 'topic', value: 'x' }, { field: 'terms', value: 'true' }] })
    assert.equal((reads.at(-1) as { id: unknown }).id, 8)
  })

  it('refuses a shown required field left empty, with the messages of the site\'s form', async () => {
    await assert.rejects(
      run({ form: 7, submissionData: [{ field: 'topic', value: 'sales' }, { field: 'terms', value: 'false' }] }),
      (error: unknown) => error instanceof ValidationError && assert.deepEqual(messagesOf(error), ['Company: Enter your company.', 'Terms: Tick this box to continue.']) === undefined,
    )
    // A question label and the field's own error message.
    const questions = formSubmissionConditions()
    const asked = [
      { blockType: 'radio', name: 'worked', label: 'Have you worked in retail before?', required: true },
      { blockType: 'radio', name: 'tattoos', label: 'Tattoos', required: true, errorMessage: 'Tell us if you have tattoos.' },
    ]
    const askedReq = { payload: { findByID: async () => ({ id: 9, fields: asked }) } }
    await assert.rejects(
      questions({ collection: { slug: 'form-submissions' }, data: { form: 9, submissionData: [] }, operation: 'create', req: askedReq, context: {} } as never),
      (error: unknown) =>
        assert.deepEqual(messagesOf(error), ['Have you worked in retail before? Choose an option.', 'Tattoos: Tell us if you have tattoos.']) === undefined,
    )
  })

  it('leaves updates and unknown forms alone', async () => {
    const data = { form: 7, submissionData: [] }
    assert.equal(await run(data, 'update'), data)
    const missing = { form: 404, submissionData: [] }
    assert.equal(await run(missing), missing)
  })

  it('leaves a create alone when server code says it checked the answers', async () => {
    const count = reads.length
    const data = { form: 7, submissionData: [{ field: 'company', value: 'Acme' }] }
    const result = await hook({ collection: { slug: 'form-submissions' }, data, operation: 'create', req, context: { [FORM_CHECKED_CONTEXT]: true } } as never)
    assert.equal(result, data)
    assert.equal(reads.length, count, 'the form is not even read')
    // Any other value of the flag does not count.
    await assert.rejects(hook({ collection: { slug: 'form-submissions' }, data, operation: 'create', req, context: { [FORM_CHECKED_CONTEXT]: 'yes' } } as never))
  })
})
