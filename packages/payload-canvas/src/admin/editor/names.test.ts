import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Block } from '../../core/types'
import { blockPreview, blockSummary } from './names'

const text = (value: string) => ({ type: 'text', text: value })
const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children })
const heading = (...children: unknown[]) => ({ type: 'heading', tag: 'h3', children })

test('a rich text row shows its first paragraph with the link text in it', () => {
  const block: Block = {
    id: 'r',
    type: 'richText',
    props: {
      content: {
        root: {
          type: 'root',
          children: [paragraph(), paragraph(text('Rich paragraph with a '), { type: 'link', children: [text('link')] }, text(' inside.'))],
        },
      },
    },
  }
  assert.equal(blockPreview(block), 'Rich paragraph with a link inside.')
})

test('a container takes its name from text before menus and buttons', () => {
  const hero: Block = {
    id: 'h',
    type: 'stack',
    slots: {
      children: [
        { id: 'm', type: 'menu', props: { title: 'Main' } },
        { id: 't', type: 'text', props: { text: 'Northwind Studio builds websites' } },
      ],
    },
  }
  assert.equal(blockPreview(hero), 'Northwind Studio builds websites')
  const buttons: Block = { id: 'b', type: 'stack', slots: { children: [{ id: 'x', type: 'button', props: { label: 'Start a project' } }] } }
  assert.equal(blockPreview(buttons), 'Start a project')
})

test('a form message field shows the start of its rich text, like other fields show their label', () => {
  const message: Block = {
    id: 'msg',
    type: 'formMessage',
    props: { message: { root: { type: 'root', children: [paragraph(), heading(text('Personal details')), paragraph(text('We keep them private.'))] } } },
  }
  assert.equal(blockSummary(message, 'Message'), 'Message · Personal details')
  const long: Block = { id: 'long', type: 'formMessage', props: { message: { root: { type: 'root', children: [paragraph(text('x'.repeat(120)))] } } } }
  assert.equal(blockPreview(long).length, 80)
  assert.ok(blockPreview(long).endsWith('…'))
  // Text sent as a plain string (older data), an empty message, and a field with a label.
  assert.equal(blockPreview({ id: 's', type: 'formMessage', props: { message: 'Hello there' } }), 'Hello there')
  assert.equal(blockSummary({ id: 'e', type: 'formMessage', props: { message: { root: { type: 'root', children: [paragraph()] } } } }, 'Message'), 'Message')
  assert.equal(blockSummary({ id: 't', type: 'formText', props: { name: 'first', label: 'First Name' } }, 'Text'), 'Text · First Name')
})
