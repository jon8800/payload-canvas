import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { defaultBlocks } from '../blocks'
import { extendBlock, upgradeLayout } from './blocks'
import type { BlockDefinition, Layout } from './types'

const named = (def: BlockDefinition | undefined) => (def?.fields ?? []).map((f) => ('name' in f ? f.name : f.type))

describe('extendBlock', () => {
  it('adds fields after the block’s own and keeps every other definition', () => {
    const list = defaultBlocks()
    const out = extendBlock(list, 'button', { fields: [{ name: 'arrow', type: 'checkbox', label: 'Arrow' }] })
    assert.notEqual(out, list)
    assert.deepEqual(named(out.find((d) => d.type === 'button')), ['label', 'link', 'arrow'])
    assert.deepEqual(named(list.find((d) => d.type === 'button')), ['label', 'link'])
    for (const [index, def] of list.entries()) if (def.type !== 'button') assert.equal(out[index], def)
  })

  it('takes a function that returns the keys to change, and keeps the rest', () => {
    const list = defaultBlocks()
    const before = list.find((d) => d.type === 'button')!
    const out = extendBlock(list, 'button', (def) => ({ fields: [...def.fields, { name: 'arrow', type: 'checkbox' }] }))
    const after = out.find((d) => d.type === 'button')!
    assert.equal(after.ai, before.ai)
    assert.equal(after.defaultClassName, before.defaultClassName)
    assert.deepEqual(named(after), ['label', 'link', 'arrow'])
  })

  it('joins parts and classes, and runs a new upgrade after the block’s own', () => {
    const base: BlockDefinition[] = [
      {
        type: 'card',
        label: 'Card',
        fields: [],
        parts: { title: { label: 'Title' } },
        classes: ['flex'],
        ai: { description: 'A card.' },
        upgrade: (block) => (block.props?.old ? { ...block, props: { mid: block.props.old } } : block),
      },
    ]
    const out = extendBlock(base, 'card', {
      parts: { icon: { label: 'Icon' } },
      classes: ['flex', 'grid'],
      upgrade: (block) => (block.props?.mid ? { ...block, props: { now: block.props.mid } } : block),
    })
    const card = out[0]
    assert.deepEqual(Object.keys(card.parts ?? {}), ['title', 'icon'])
    assert.deepEqual(card.classes, ['flex', 'grid'])
    assert.equal(card.ai?.description, 'A card.')
    const layout: Layout = { version: 1, blocks: [{ id: 'a', type: 'card', props: { old: 1 } }] }
    assert.deepEqual(upgradeLayout(layout, out).blocks[0].props, { now: 1 })
  })

  it('throws for a missing type or a changed type', () => {
    assert.throws(() => extendBlock(defaultBlocks(), 'buton', {}), /no block of type "buton"/)
    assert.throws(() => extendBlock(defaultBlocks(), 'button', () => ({ type: 'cta' })), /must not change the block's type/)
  })
})
