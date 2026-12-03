import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../../blocks'
import { countSlotItems, LIST_ITEMS_PROP, type Block, type Layout } from '../../core'
import { attachListItems, listChildren, RenderLayout } from '../index'

const blocks = defaultBlocks()
const render = (layout: Layout, mode?: 'canvas') => renderToStaticMarkup(createElement(RenderLayout, { blocks, layout, ...(mode ? { mode } : {}) }))
const docs = [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }]
const list = (as?: string): Block => ({
  id: 'l',
  type: 'collectionList',
  className: 'grid gap-4',
  props: { collection: 'posts', ...(as ? { as } : {}) },
  slots: { item: [{ id: 'h', type: 'heading', bindings: { text: 'title' }, props: { level: '3' } }] },
})
const page = (...children: Block[]): Layout => ({ version: 1, blocks: [{ id: 'g', type: 'grid', className: 'grid', slots: { children } }] })
const withDocs = (layout: Layout) => attachListItems(layout, new Map([['l', docs]]))

describe('collectionList `as`', () => {
  it('div by default, ul and ol as asked', () => {
    assert.match(render(withDocs(page(list()))), /<div class="grid builder-css"><div class="grid gap-4 builder-css"><h3/)
    assert.match(render(withDocs(page(list('ul')))), /<ul class="grid gap-4 builder-css"><h3/)
    assert.match(render(withDocs(page(list('ol')))), /<ol class="grid gap-4 builder-css">/)
  })

  it('none: the items are children of the parent on the site; the canvas keeps a marked display: contents box', () => {
    const html = render(withDocs(page(list('none'))))
    assert.match(html, /^<div class="grid builder-css"><h3[^>]*>One<\/h3><h3[^>]*>Two<\/h3><\/div>$/)
    const canvas = render(withDocs(page(list('none'))), 'canvas')
    assert.match(canvas, /data-block-id="l"[^>]*data-builder-contents="" style="display:contents"/)
  })

  it('the definition offers div, ul, ol and none on both list blocks', () => {
    for (const type of ['collectionList', 'repeat']) {
      const field = blocks.find((b) => b.type === type)!.fields.find((f) => 'name' in f && f.name === 'as') as { options: Array<{ value: string }> }
      assert.deepEqual(field.options.map((o) => o.value), ['div', 'ul', 'ol', 'none'])
    }
  })
})

describe('countSlotItems', () => {
  it('counts an unwrapped list as its items and skips hidden blocks', () => {
    const items = { ...list('none'), props: { ...list('none').props, [LIST_ITEMS_PROP]: docs } }
    const slot: Block[] = [{ id: 'a', type: 'text' }, items, { id: 'h', type: 'text', hidden: true }, list()]
    assert.equal(countSlotItems(slot), 4)
    assert.equal(countSlotItems(slot, { includeHidden: true }), 5)
    // Nothing loaded yet; an empty list with "When empty" content counts as one.
    assert.equal(countSlotItems([list('none')]), 0)
    assert.equal(countSlotItems([{ ...list('none'), slots: { empty: [{ id: 'e', type: 'text' }] } }]), 1)
    assert.equal(countSlotItems(undefined), 0)
  })
})

const texts = (root: Element) => listChildren(root.firstElementChild!).map((el) => el.textContent)

describe('listChildren', () => {
  it('looks through the canvas boxes, so canvas and site give the same children', async () => {
    const require = createRequire(import.meta.url)
    const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
    const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
    const { Window } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)
    const window = new Window()
    const site = window.document.createElement('div')
    site.innerHTML = render(withDocs(page(list('none'))))
    const canvas = window.document.createElement('div')
    canvas.innerHTML = render(withDocs(page(list('none'))), 'canvas')
    assert.deepEqual(texts(site), ['One', 'Two'])
    assert.deepEqual(texts(canvas), ['One', 'Two'])
    await window.happyDOM.abort()
  })
})
