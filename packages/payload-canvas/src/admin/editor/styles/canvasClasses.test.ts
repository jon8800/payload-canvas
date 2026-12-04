import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'

import { classesOnCanvas } from './canvasClasses'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

function page(html: string): Document {
  const window = new DOMWindow()
  window.document.body.innerHTML = html
  return window.document as unknown as Document
}

describe('classesOnCanvas', () => {
  it('is true when the block’s element has the marker', () => {
    assert.equal(classesOnCanvas(page('<section data-block-id="a" class="p-4 builder-css"></section>'), 'a'), true)
  })

  it('is true when an inner element of the block has it', () => {
    assert.equal(classesOnCanvas(page('<div data-block-id="a"><section class="p-4 builder-css"></section></div>'), 'a'), true)
  })

  it('is false when the component drops its classes', () => {
    assert.equal(classesOnCanvas(page('<section data-block-id="a" class="hero"><h2>Hi</h2></section>'), 'a'), false)
  })

  it('does not count child blocks, parts or list copies', () => {
    const html =
      '<div data-block-id="a">' +
      '<p data-block-id="b" class="text-lg builder-css"></p>' +
      '<div data-builder-style-part="arrow" class="size-8 builder-css"></div>' +
      '<div data-builder-repeat=""><span class="p-2 builder-css"></span></div>' +
      '</div>'
    assert.equal(classesOnCanvas(page(html), 'a'), false)
  })

  it('counts any copy of a block shown twice', () => {
    const html = '<div data-block-id="a" class="hero"></div><div data-block-id="a" class="p-4 builder-css"></div>'
    assert.equal(classesOnCanvas(page(html), 'a'), true)
  })

  it('is null when the canvas does not show the component', () => {
    assert.equal(classesOnCanvas(page(''), 'a'), null)
    assert.equal(classesOnCanvas(page('<div data-block-id="a" data-builder-unknown="">Hero: no preview</div>'), 'a'), null)
    assert.equal(classesOnCanvas(page('<div data-block-id="a" data-builder-server="error">Failed</div>'), 'a'), null)
    assert.equal(classesOnCanvas(null, 'a'), null)
  })
})
