import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { BlockDefinition } from '../../core/types'
import { contentFirst, parseTabPicks, preferredTab, tabFor } from './inspectorTab'

const text = { name: 'text', type: 'text' } as BlockDefinition['fields'][number]

const stack: BlockDefinition = { type: 'stack', label: 'Stack', fields: [{ name: 'as', type: 'text' }] as BlockDefinition['fields'], defaultClassName: 'flex flex-col', slots: { children: {} } }
const hero: BlockDefinition = { type: 'hero', label: 'Hero', fields: [text] }
const carousel: BlockDefinition = { type: 'carousel', label: 'Carousel', fields: [text], parts: { arrows: { label: 'Arrows', defaultClassName: 'size-8' } } }
const slider: BlockDefinition = { type: 'slider', label: 'Slider', fields: [text], slots: { slides: { styles: true, defaultClassName: 'flex' } } }
const divider: BlockDefinition = { type: 'divider', label: 'Divider', fields: [] }
const pinned: BlockDefinition = { type: 'pinned', label: 'Pinned', fields: [text], defaultTab: 'styles' }
const quiet: BlockDefinition = { type: 'quiet', label: 'Quiet', fields: [text], defaultClassName: 'p-4', defaultTab: 'content' }

describe('contentFirst', () => {
  it('is true for a block with fields and no default classes', () => {
    assert.equal(contentFirst(hero), true)
  })

  it('is false with default classes on the block, a part or a styled slot', () => {
    assert.equal(contentFirst(stack), false)
    assert.equal(contentFirst(carousel), false)
    assert.equal(contentFirst(slider), false)
  })

  it('is false without fields or without a definition', () => {
    assert.equal(contentFirst(divider), false)
    assert.equal(contentFirst(undefined), false)
  })
})

describe('preferredTab', () => {
  it('opens a block whose look is not class-driven on Content', () => {
    assert.equal(preferredTab(hero, 'hero', {}, 'styles'), 'content')
  })

  it('keeps the last pick for class-driven blocks', () => {
    assert.equal(preferredTab(stack, 'stack', {}, 'styles'), 'styles')
    assert.equal(preferredTab(stack, 'stack', {}, 'motion'), 'motion')
  })

  it('follows the definition’s defaultTab over both rules', () => {
    assert.equal(preferredTab(pinned, 'pinned', {}, 'content'), 'styles')
    assert.equal(preferredTab(quiet, 'quiet', {}, 'styles'), 'content')
  })

  it('keeps the tab picked by hand for the same block type first', () => {
    assert.equal(preferredTab(hero, 'hero', { hero: 'styles' }, 'content'), 'styles')
    assert.equal(preferredTab(pinned, 'pinned', { pinned: 'motion' }, 'content'), 'motion')
    // A pick for another type does not count.
    assert.equal(preferredTab(hero, 'hero', { stack: 'styles' }, 'styles'), 'content')
  })
})

describe('tabFor', () => {
  it('opens a just added block with fields on Content', () => {
    assert.equal(tabFor('styles', stack, true, true), 'content')
  })

  it('opens Styles for a block without fields', () => {
    assert.equal(tabFor('content', divider, false, true), 'styles')
  })

  it('opens Content for a block without styles', () => {
    assert.equal(tabFor('styles', { ...hero, styles: false }, false, true), 'content')
  })

  it('opens Content when Motion and Advanced do not exist', () => {
    assert.equal(tabFor('motion', stack, false, false), 'content')
  })
})

describe('parseTabPicks', () => {
  it('keeps known tabs and drops the rest', () => {
    assert.deepEqual(parseTabPicks('{"hero":"styles","stack":"nope","grid":"motion"}'), { hero: 'styles', grid: 'motion' })
  })

  it('gives no picks for empty, broken or non-object values', () => {
    assert.deepEqual(parseTabPicks(null), {})
    assert.deepEqual(parseTabPicks('{'), {})
    assert.deepEqual(parseTabPicks('["styles"]'), {})
  })
})
