import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Block as PayloadBlockConfig } from 'payload'

import { checkboxesFormField, consentFormField } from './fieldConfigs'
import { formFieldBlocks } from './blocks'

type Loose = { name?: string; type?: string; fields?: Loose[]; tabs?: { fields: Loose[] }[] }

/** The names of the first row of a definition's fields (inside the first tab when there are tabs). */
function firstRow(fields: unknown[]): (string | undefined)[] {
  const list = fields as Loose[]
  const top = list[0]?.type === 'tabs' ? (list[0].tabs?.[0]?.fields ?? []) : list
  const row = top.find((f) => f.type === 'row')
  return (row?.fields ?? []).map((f) => f.name)
}

test('form fields show the label before the name, also for the plugin’s own field types', () => {
  // The plugin's text field puts the name first.
  const text: PayloadBlockConfig = {
    slug: 'text',
    fields: [
      {
        type: 'row',
        fields: [
          { name: 'name', type: 'text', required: true },
          { name: 'label', type: 'text' },
        ],
      },
      { name: 'required', type: 'checkbox' },
    ],
  }
  const [def, checkboxes, consent] = formFieldBlocks([text, checkboxesFormField, consentFormField])
  assert.deepEqual(firstRow(def!.fields as unknown[]), ['label', 'name'])
  assert.deepEqual(firstRow(checkboxes!.fields as unknown[]), ['label', 'name'])
  assert.deepEqual(firstRow(consent!.fields as unknown[]), ['label', 'name'])
})

const slug = (s: string): PayloadBlockConfig => ({ slug: s, fields: [] })

test('each choice field type has its own icon', () => {
  const icons = formFieldBlocks(['checkbox', 'checkboxes', 'consent', 'select', 'country', 'state', 'textarea', 'message'].map(slug)).map((def) => def.icon)
  assert.equal(new Set(icons).size, icons.length)
})
