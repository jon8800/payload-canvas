import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { isContainerBlock, mainGroup } from './mainGroup'

describe('isContainerBlock', () => {
  it('counts the built-in containers without a definition', () => {
    for (const type of ['stack', 'grid', 'collectionList', 'repeat']) assert.equal(isContainerBlock(type, undefined), true, type)
  })

  it('counts any block with slots', () => {
    assert.equal(isContainerBlock('moveSection', { slots: { children: {} } }), true)
    assert.equal(isContainerBlock('carousel', { slots: { slides: {}, arrows: {} } }), true)
  })

  it('does not count a block without slots', () => {
    assert.equal(isContainerBlock('workPiece', {}), false)
    assert.equal(isContainerBlock('workPiece', { slots: {} }), false)
  })
})

describe('mainGroup', () => {
  it('opens Layout for a custom block with slots', () => {
    assert.equal(mainGroup('moveSection', { slots: { children: {} } }), 'layout')
  })

  it('keeps Typography for text blocks that hold blocks (a link, a list)', () => {
    assert.equal(mainGroup('link', { slots: { children: {} } }), 'typography')
    assert.equal(mainGroup('list', { slots: { items: {} } }), 'typography')
  })

  it('opens Size for media and nothing for other leaves', () => {
    assert.equal(mainGroup('image', {}), 'size')
    assert.equal(mainGroup('workPiece', {}), null)
  })
})
