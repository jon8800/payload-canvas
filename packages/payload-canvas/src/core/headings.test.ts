import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../blocks'
import { RenderLayout } from '../react'
import { accentAt, headingId, lexicalText, richTextHeadings } from './headings'
import type { Layout } from './types'

const text = (value: string) => ({ type: 'text', text: value, format: 0, version: 1 })
const heading = (tag: string, value: string) => ({ type: 'heading', tag, version: 1, children: [text(value)] })
const content = {
  root: {
    type: 'root',
    version: 1,
    children: [heading('h2', 'Our prices'), { type: 'paragraph', version: 1, children: [text('From $450.')] }, heading('h2', 'Our prices'), heading('h3', 'Über uns & Café')],
  },
}

describe('heading ids', () => {
  it('headingId removes accents and joins words with "-"', () => {
    assert.equal(headingId('Über uns & Preise'), 'uber-uns-preise')
    assert.equal(headingId('  -- FAQ: 24/7? --'), 'faq-24-7')
    assert.equal(headingId('Добро пожаловать'), 'добро-пожаловать')
    assert.equal(headingId('!!!'), '')
  })
  it('richTextHeadings lists the headings in order with unique ids', () => {
    assert.deepEqual(
      richTextHeadings(content).map(({ id, text: t, level }) => [id, t, level]),
      [['our-prices', 'Our prices', 2], ['our-prices-2', 'Our prices', 2], ['uber-uns-cafe', 'Über uns & Café', 3]],
    )
    assert.deepEqual(richTextHeadings(null), [])
    assert.deepEqual(richTextHeadings({ root: { children: [heading('h2', '  Two\n words ')] } }).map((h) => h.text), ['Two words'])
    assert.equal(lexicalText({ children: [{ text: 'a' }, { children: [{ text: ' b ' }] }] }), 'a b')
    assert.equal(lexicalText(null), '')
  })
  it('the field and richText blocks put the ids on rich text headings', () => {
    const blocks = defaultBlocks()
    const layout: Layout = {
      version: 1,
      blocks: [
        { id: 'p', type: 'field', props: { path: 'price|currency:USD' } },
        { id: 'b', type: 'field', props: { path: 'body' } },
        { id: 'r', type: 'richText', props: { content } },
      ],
    }
    const html = renderToStaticMarkup(
      createElement(RenderLayout, { layout, blocks, context: { collection: 'posts', doc: { id: 1, price: 1200, publishedAt: '2026-10-21T20:00:00.000Z', body: content } } }),
    )
    assert.match(html, /<div>\$1,200<\/div>/)
    assert.equal(html.match(/<h2 id="our-prices">Our prices<\/h2>/g)?.length, 2)
    assert.equal(html.match(/<h2 id="our-prices-2">/g)?.length, 2)
    assert.equal(html.match(/<h3 id="uber-uns-cafe">/g)?.length, 2)
  })
})

describe('accentAt', () => {
  it('finds the highlighted words only as whole words', () => {
    assert.equal(accentAt('Your home, our roof', 'our'), 11)
    assert.equal(accentAt('Yours and ours', 'our'), -1)
    assert.equal(accentAt('We make and run.', 'make and run.'), 3)
    assert.equal(accentAt('Remake it', 'make'), -1)
    assert.equal(accentAt("Bear's way", 'Bear'), 0)
    assert.equal(accentAt('Café au lait', 'Caf'), -1)
    assert.equal(accentAt('Price (USD) here', '(USD)'), 6)
    assert.equal(accentAt('anything', ''), -1)
    assert.equal(accentAt('anything', undefined), -1)
  })
})
