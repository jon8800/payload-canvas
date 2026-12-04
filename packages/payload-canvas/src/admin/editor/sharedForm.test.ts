import assert from 'node:assert/strict'
import { test } from 'node:test'

import { conditionMet, readCondition } from '../../core/conditions'
import type { Layout } from '../../core/types'
import { formSettingsFields } from '../../forms/pageForms'
import { editedFormIds, inSharedForm } from './sharedForm'

const layout: Layout = {
  version: 1,
  blocks: [
    {
      id: 'edit',
      type: 'form',
      props: { mode: 'saved', form: 2, formEdit: { form: 2, hash: 'h' } },
      slots: { children: [{ id: 'name', type: 'formText', props: { name: 'name' } }] },
    },
    { id: 'plain', type: 'form', props: { mode: 'saved', form: 3 } },
    { id: 'built', type: 'form', props: { mode: 'build' }, slots: { children: [{ id: 'email', type: 'formEmail' }] } },
  ],
}

test('a field of a saved form edited on the page is part of a shared form; other fields are not', () => {
  assert.equal(inSharedForm(layout, 'name'), true)
  assert.equal(inSharedForm(layout, 'edit'), true)
  assert.equal(inSharedForm(layout, 'plain'), false)
  assert.equal(inSharedForm(layout, 'email'), false)
  assert.equal(inSharedForm(layout, null), false)
  assert.deepEqual([...editedFormIds(layout)], ['2'])
})

test('the form settings show for a form built here and for a saved form edited here, not for a read-only saved form', () => {
  const [section] = formSettingsFields([{ name: 'title', type: 'text' }])
  const condition = readCondition(section)!
  assert.equal(conditionMet(condition, { mode: 'build' }), true)
  assert.equal(conditionMet(condition, {}), true)
  assert.equal(conditionMet(condition, { mode: 'saved' }), false)
  assert.equal(conditionMet(condition, { mode: 'saved', formEdit: { form: 2, hash: 'h' } }), true)
})
