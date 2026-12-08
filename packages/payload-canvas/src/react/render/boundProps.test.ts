import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../../blocks'
import { defineBlock } from '../../core/blocks'
import type { Block, TemplateContext } from '../../core'
import { serverBlockOf } from '../canvas/ServerBlock'
import { RenderLayout } from '../index'
import { withBoundProps } from './marks'
import type { BlockComponentProps } from './types'

// A server block of a site: the chapter number and the row id come from the repeat's row.
const chapter = defineBlock({
  type: 'chapter',
  label: 'Chapter',
  fields: [
    { name: 'row', type: 'number' },
    { name: 'rowId', type: 'text' },
    { name: 'story', type: 'text' },
  ],
})
const blocks = [...defaultBlocks(), chapter]
const context: TemplateContext = { collection: 'stories', doc: { id: 1, slug: 'harbour', chapters: [{ id: 'c1' }, { id: 'c2' }] } }
const item: Block = { id: 'ch', type: 'chapter', props: { story: 'fallback' }, bindings: { row: '$index', rowId: 'id', story: '$page.slug' } }
const repeat: Block = { id: 'r', type: 'repeat', props: { path: 'chapters' }, slots: { item: [item] } }

function seenProps(mode: 'site' | 'canvas', component: (props: BlockComponentProps) => null) {
  renderToStaticMarkup(createElement(RenderLayout, { layout: { version: 1, blocks: [repeat] }, blocks, context, mode, components: { chapter: component } }))
}

test('the site binds $index to a number prop as a number, and an array row id', () => {
  const seen: unknown[] = []
  seenProps('site', ({ props }) => (seen.push([props.row, props.rowId, props.story]), null))
  assert.deepEqual(seen, [
    [1, 'c1', 'harbour'],
    [2, 'c2', 'harbour'],
  ])
})

test('a canvas server block in a repeat gets the row values, and sends them in place of its bindings', () => {
  const seen: Array<Record<string, unknown> | undefined> = []
  const Server = withBoundProps(({ boundProps }: BlockComponentProps) => (seen.push(boundProps), null))
  seenProps('canvas', Server)
  assert.deepEqual(seen, [
    { row: 1, rowId: 'c1', story: 'harbour' },
    { row: 2, rowId: 'c2', story: 'harbour' },
  ])
  assert.deepEqual(serverBlockOf(item, seen[1]), { id: 'ch', type: 'chapter', props: { story: 'harbour', row: 2, rowId: 'c2' } })
  // Outside an item the server binds the stored block to the page's document itself.
  assert.equal(serverBlockOf(item, undefined), item)
  // Components without the mark never get the values.
  const plain: unknown[] = []
  seenProps('canvas', ({ boundProps }) => (plain.push(boundProps), null))
  assert.deepEqual(plain, [undefined, undefined])
})
