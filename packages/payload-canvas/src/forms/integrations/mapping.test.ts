import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { fieldKind, guessSource, joinTargets, mappedValues, resolveMapping, valueOfSource } from './mapping'
import type { FormIntegrationTarget, IntegrationFormField } from './types'

const field = (name: string, label = name, blockType = 'text'): IntegrationFormField => ({ name, label, blockType })
const target = (key: string, label: string, kind?: FormIntegrationTarget['kind']): FormIntegrationTarget => ({ key, label, ...(kind ? { kind } : {}) })
const EMAIL = target('email', 'Email', 'email')
const FIRST = target('FNAME', 'First name', 'firstName')
const LAST = target('LNAME', 'Last name', 'lastName')

describe('fieldKind', () => {
  it('reads the type, the label, then the name', () => {
    assert.equal(fieldKind(field('field_1', 'How do we reach you?', 'email')), 'email')
    assert.equal(fieldKind(field('field_2', 'First name')), 'firstName')
    assert.equal(fieldKind(field('lastName', 'Nachname')), 'lastName')
    assert.equal(fieldKind(field('x', 'Surname')), 'lastName')
    assert.equal(fieldKind(field('name')), 'fullName')
    assert.equal(fieldKind(field('company_name', 'Company name')), 'company')
    assert.equal(fieldKind(field('mobile', 'Mobile')), 'phone')
    assert.equal(fieldKind(field('postcode', 'Postcode')), 'postcode')
    assert.equal(fieldKind(field('q', 'Anything else?', 'textarea')), 'message')
    assert.equal(fieldKind(field('colour', 'Favourite colour')), null)
  })

  it('never takes a tick box, a file or a text block', () => {
    for (const type of ['checkbox', 'consent', 'file', 'message']) assert.equal(fieldKind(field('email', 'Email me news', type)), null)
  })
})

describe('guessSource', () => {
  const split = [field('first', 'First name'), field('last', 'Last name'), field('email', 'Email', 'email')]

  it('matches the usual contact fields', () => {
    assert.equal(guessSource(EMAIL, split), 'email')
    assert.equal(guessSource(FIRST, split), 'first')
    assert.equal(guessSource(LAST, split), 'last')
    assert.equal(guessSource(target('PHONE', 'Phone', 'phone'), split), null)
  })

  it('splits one name field into first and last name', () => {
    const fields = [field('name', 'Your name')]
    assert.equal(guessSource(FIRST, fields), 'name:first')
    assert.equal(guessSource(LAST, fields), 'name:rest')
    assert.equal(valueOfSource('name:first', { name: ' Ada King Lovelace ' }), 'Ada')
    assert.equal(valueOfSource('name:rest', { name: ' Ada King Lovelace ' }), 'King Lovelace')
    assert.equal(valueOfSource('name:rest', { name: 'Ada' }), '')
  })

  it('matches the same name on both sides', () => {
    assert.equal(guessSource(target('MMERGE5', 'Topic'), [field('topic', 'What is it about?')]), 'topic')
    assert.equal(guessSource(target('TOPIC', 'x'), [field('topic', 'What is it about?')]), 'topic')
  })
})

describe('resolveMapping', () => {
  const fields = [field('name', 'Name'), field('email', 'Email', 'email'), field('work', 'Work email', 'email')]

  it('keeps the guess, and what the editor changed over it', () => {
    const rows = resolveMapping([EMAIL, FIRST, LAST], fields, { email: 'work', LNAME: false })
    assert.deepEqual(
      rows.map((row) => [row.source, row.guessed, row.missing]),
      [
        ['work', false, false],
        ['name:first', true, false],
        [null, false, false],
      ],
    )
    assert.deepEqual(mappedValues(rows, { name: 'Ada L', work: 'a@b.co', email: 'x@y.z' }), { email: 'a@b.co', FNAME: 'Ada' })
  })

  it('says when a chosen field is gone from the form', () => {
    assert.equal(resolveMapping([EMAIL], fields, { email: 'old' })[0]!.missing, true)
    assert.equal(resolveMapping([FIRST], fields, { FNAME: 'name:first' })[0]!.missing, false)
  })

  it('takes the service’s own labels and keeps the kind and the requirement', () => {
    const joined = joinTargets([{ ...EMAIL, required: true }, FIRST], [target('FNAME', 'Vorname'), target('CITY', 'City')])
    assert.deepEqual(joined, [{ ...EMAIL, required: true }, { key: 'FNAME', label: 'Vorname', kind: 'firstName', required: undefined }, { key: 'CITY', label: 'City' }])
  })
})
