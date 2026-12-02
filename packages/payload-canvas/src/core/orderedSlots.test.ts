import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { orderedSlots } from './blocks'
import type { BlockDefinition } from './types'

const card: BlockDefinition = { type: 'card', label: 'Card', fields: [], slots: { words: { label: 'Words' }, work: { label: 'Work' } } }

describe('orderedSlots', () => {
  it('gives the slots in the definition order, then slots the definition does not name', () => {
    const block = { slots: { work: [], extra: [], words: [{ id: 'a', type: 'text' }] } }
    assert.deepEqual(orderedSlots(block, card).map(([name]) => name), ['words', 'work', 'extra'])
    assert.equal(orderedSlots(block, card)[0]![1][0]!.id, 'a')
  })

  it('skips declared slots the block does not store, and keeps the stored order without a definition', () => {
    assert.deepEqual(orderedSlots({ slots: { work: [] } }, card).map(([name]) => name), ['work'])
    assert.deepEqual(orderedSlots({ slots: { work: [], words: [] } }, undefined).map(([name]) => name), ['work', 'words'])
    assert.deepEqual(orderedSlots({}, card), [])
  })
})
