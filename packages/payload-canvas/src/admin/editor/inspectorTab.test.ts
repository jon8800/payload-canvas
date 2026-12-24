import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { sectionRefBlock } from '../../blocks/builtins/sectionRef'
import type { BlockDefinition } from '../../core/types'
import { blockTabs, contentFirst, parseTabPicks, preferredTab, tabFor } from './inspectorTab'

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

  it('before the first pick, opens content blocks on Content and containers on Styles', () => {
    const heading: BlockDefinition = { type: 'heading', label: 'Heading', fields: [text], defaultClassName: 'text-3xl' }
    assert.equal(preferredTab(heading, 'heading', {}, null), 'content')
    assert.equal(preferredTab(stack, 'stack', {}, null), 'styles')
    assert.equal(preferredTab(heading, 'heading', {}, 'styles'), 'styles')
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

describe('blockTabs', () => {
  it('shows every tab for a styled block in a JSON layout', () => {
    assert.deepEqual(blockTabs(stack, true), ['content', 'styles', 'motion', 'advanced'])
  })

  it('leaves out Styles for a block without styles or parts', () => {
    assert.deepEqual(blockTabs({ ...hero, styles: false }, true), ['content', 'motion', 'advanced'])
  })

  it('keeps Styles for a block without styles that has parts', () => {
    assert.deepEqual(blockTabs({ ...carousel, styles: false }, true), ['content', 'styles', 'motion', 'advanced'])
  })

  it('gives a live saved section Advanced (to hide it) but no Styles or Motion', () => {
    assert.deepEqual(blockTabs(sectionRefBlock(), true), ['content', 'advanced'])
  })

  it('leaves out Motion and Advanced when the layout cannot store them', () => {
    assert.deepEqual(blockTabs(stack, false), ['content', 'styles'])
    assert.deepEqual(blockTabs({ ...hero, styles: false }, false), ['content'])
  })
})

describe('tabFor', () => {
  const all = blockTabs(stack, true)

  it('opens a just added block with fields on Content', () => {
    assert.equal(tabFor('styles', stack, true, all), 'content')
  })

  it('opens Styles for a block without fields', () => {
    assert.equal(tabFor('content', divider, false, blockTabs(divider, true)), 'styles')
  })

  it('opens Content for a block without the preferred tab', () => {
    const plain = { ...hero, styles: false }
    assert.equal(tabFor('styles', plain, false, blockTabs(plain, true)), 'content')
    assert.equal(tabFor('motion', stack, false, blockTabs(stack, false)), 'content')
    assert.equal(tabFor('motion', sectionRefBlock(), false, blockTabs(sectionRefBlock(), true)), 'content')
  })

  it('keeps Advanced for a live saved section', () => {
    assert.equal(tabFor('advanced', sectionRefBlock(), false, blockTabs(sectionRefBlock(), true)), 'advanced')
  })

  it('opens Styles on a block without styles that has parts', () => {
    const parted = { ...carousel, styles: false }
    assert.equal(tabFor('styles', parted, false, blockTabs(parted, true)), 'styles')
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
