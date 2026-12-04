import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Block, Layout } from '../core/types'
import { formFieldType } from './blocks'
import { FORM_BLOCK, FORM_EDIT_PROP, FORM_SLOT, formEditOf, isSavedFormEdit } from './pageForms'
import { withPublicForms } from './pageSync'
import { formBlockView } from './react/formBlock'
import { planSavedFormEdit, savedFormEditContent, savedFormEdits, withoutSavedFormEdits } from './savedEdit'

const settings = ['title', 'submitButtonLabel', 'confirmationType', 'confirmationMessage', 'emails']

const doc = {
  id: 2,
  title: 'Website enquiry',
  submitButtonLabel: 'Send it',
  confirmationType: 'message',
  confirmationMessage: { root: { children: [] } },
  emails: [{ id: 'e1', emailTo: 'team@example.com', subject: 'New enquiry' }],
  fields: [
    { id: 'r1', blockType: 'text', name: 'name', label: 'Your name' },
    { id: 'r2', blockType: 'hidden', name: 'type', value: 'enquiry' },
  ],
}

/** A saved Form block on a page, holding the copy "Edit fields here" made. */
function edited(change?: (block: Block) => Block): Block {
  const content = savedFormEditContent(doc, [], settings)!
  const block: Block = {
    id: 'f',
    type: FORM_BLOCK,
    props: { mode: 'saved', form: 2, ...content.props, [FORM_EDIT_PROP]: content.edit },
    slots: { [FORM_SLOT]: content.children },
  }
  return change ? change(block) : block
}

const relabel = (label: string) => (block: Block): Block => ({
  ...block,
  slots: { [FORM_SLOT]: block.slots![FORM_SLOT]!.map((child) => (child.id === 'r1' ? { ...child, props: { ...child.props, label } } : child)) },
})

describe('savedFormEditContent', () => {
  it('copies the fields (hidden ones too, row id = block id), the settings and a Submit button; the block stays a saved form', () => {
    const content = savedFormEditContent(doc, [], settings)!
    assert.deepEqual(
      content.children.map((child) => [child.id, child.type]),
      [
        ['r1', formFieldType('text')],
        ['r2', formFieldType('hidden')],
        [content.children[2]!.id, 'formSubmit'],
      ],
    )
    assert.equal(content.props.title, 'Website enquiry')
    assert.equal('mode' in content.props, false)
    assert.equal('form' in content.props, false)
    assert.deepEqual(content.edit.form, 2)
    assert.equal(isSavedFormEdit(edited()), true)
    assert.deepEqual(formEditOf(edited().props), content.edit)
  })
})

describe('planSavedFormEdit', () => {
  const current = savedFormEditContent(doc, [], settings)

  it('writes a change made on the page when the form did not change elsewhere', () => {
    const plan = planSavedFormEdit(edited(relabel('Name')), current, settings)
    assert.equal(plan.action, 'write')
    if (plan.action !== 'write') return
    assert.deepEqual((plan.data.fields as Array<{ label: string }>).map((f) => f.label), ['Name', undefined])
    assert.equal(plan.data.title, 'Website enquiry')
  })

  it('writes nothing when the page changed nothing, also after the form changed elsewhere', () => {
    assert.equal(planSavedFormEdit(edited(), current, settings).action, 'unchanged')
    const changedElsewhere = savedFormEditContent({ ...doc, title: 'Renamed' }, [], settings)
    assert.equal(planSavedFormEdit(edited(), changedElsewhere, settings).action, 'unchanged')
  })

  it('refuses to overwrite a change made elsewhere since the copy was made', () => {
    const changedElsewhere = savedFormEditContent({ ...doc, title: 'Renamed' }, [], settings)
    assert.equal(planSavedFormEdit(edited(relabel('Name')), changedElsewhere, settings).action, 'conflict')
  })

  it('drops a copy of another form, or of a form that is gone', () => {
    const other = edited((block) => ({ ...block, props: { ...block.props, form: 3 } }))
    assert.equal(planSavedFormEdit(other, current, settings).action, 'drop')
    assert.equal(planSavedFormEdit(edited(relabel('Name')), null, settings).action, 'drop')
  })
})

describe('clearing the edit', () => {
  it('leaves only the mode and the form: no fields, no settings, no emails', () => {
    const layout: Layout = { version: 1, blocks: [{ id: 'wrap', type: 'stack', slots: { children: [edited(relabel('Name'))] } }] }
    assert.deepEqual(savedFormEdits(layout).map((block) => block.id), ['f'])
    const cleared = withoutSavedFormEdits(layout, new Set(['f']))
    assert.deepEqual(cleared.blocks[0]!.slots!.children![0], { id: 'f', type: FORM_BLOCK, props: { mode: 'saved', form: 2 } })
    assert.equal(JSON.stringify(cleared).includes('team@example.com'), false)
    assert.equal(withoutSavedFormEdits(cleared, new Set(['f'])), cleared)
  })
})

describe('an edited saved form in the browser', () => {
  it('never sends the emails of the copy (withPublicForms)', () => {
    const layout: Layout = { version: 1, blocks: [edited(relabel('Name'))] }
    const out = withPublicForms(layout, settings)
    assert.equal(JSON.stringify(out).includes('team@example.com'), false)
    assert.equal(out.blocks[0]!.props!.title, 'Website enquiry')
  })

  it('shows the edited fields and settings on the canvas, over the stored form', () => {
    const block = edited((b) => relabel('Name')({ ...b, props: { ...b.props, form: doc, submitButtonLabel: 'Go' } }))
    const view = formBlockView({ block, props: block.props! })
    assert.equal(view.mode, 'saved')
    assert.equal(view.savedFieldBlocks, null)
    assert.deepEqual(view.fields.map((f) => f.label), ['Name', undefined])
    assert.equal(view.settings.submitButtonLabel, 'Go')
    assert.equal(view.settings.title, 'Website enquiry')
  })
})
