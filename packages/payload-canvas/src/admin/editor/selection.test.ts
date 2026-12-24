import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { applyOperations } from '../../core'
import type { Block, BlockDefinition, Layout, Operation } from '../../core/types'
import { blockToAdd, moveGroupOps, rangeIds, sameClassChange, selectedBlocks, shiftOps, unwrapOps, wrapOps } from './selection'
import { createEditorStore } from './store'
import { createReader, sharedReader } from './styles/model'
import { FALLBACK_TOKENS } from './styles/tokens'

const blocks: BlockDefinition[] = [
  { type: 'stack', label: 'Stack', fields: [], slots: { children: {} } },
  { type: 'text', label: 'Text', fields: [] },
  { type: 'item', label: 'Item', fields: [], ancestors: ['stack'] },
]
const limited: BlockDefinition[] = [...blocks, { type: 'box', label: 'Box', fields: [], slots: { children: { max: 2 } } }]
const box = (id: string, ...children: Block[]): Block => ({ id, type: 'box', slots: { children } })
const text = (id: string): Block => ({ id, type: 'text' })
const stack = (id: string, ...children: Block[]): Block => ({ id, type: 'stack', slots: { children } })
const page = (...list: Block[]): Layout => ({ version: 1, blocks: list })
/** The tree as text: "a s(b c)". */
const tree = (list: readonly Block[]): string => list.map((b) => (b.slots?.children?.length ? `${b.id}(${tree(b.slots.children)})` : b.id)).join(' ')
const after = (layout: Layout, ops: Operation[]) => {
  const result = applyOperations(layout, ops)
  if (!result.ok) throw new Error(result.error)
  return tree(result.layout.blocks)
}
const opsOf = (result: ReturnType<typeof wrapOps>) => {
  if (!result.ok) throw new Error(result.error)
  return result.ops
}

describe('selected blocks', () => {
  it('come in page order, without blocks inside another selected block', () => {
    const layout = page(text('a'), stack('s', text('b'), text('c')), text('d'))
    assert.deepEqual(selectedBlocks(layout, ['d', 'c', 's', 'a']).map((b) => b.id), ['a', 's', 'd'])
  })

  it('never puts more blocks into a slot than it takes', () => {
    const layout = page(text('a'), text('b'), box('m', text('x')), box('n', stack('s', text('p'), text('q'))), box('f', text('y'), stack('g', text('r'), text('t'))))
    assert.equal(moveGroupOps(layout, limited, ['a', 'b'], 'a', { parentId: 'm', slot: 'children', index: 0 }).ok, false)
    assert.equal(moveGroupOps(layout, limited, ['a', 'x'], 'a', { parentId: 'm', slot: 'children', index: 0 }).ok, true)
    // The container leaves its own place free.
    assert.equal(unwrapOps(layout, limited, 's').ok, true)
    assert.equal(unwrapOps(layout, limited, 'g').ok, false)
  })

  it('a range ends on the clicked row', () => {
    assert.deepEqual(rangeIds(['a', 'b', 'c', 'd'], 'b', 'd'), ['b', 'c', 'd'])
    assert.deepEqual(rangeIds(['a', 'b', 'c', 'd'], 'c', 'a'), ['c', 'b', 'a'])
    assert.deepEqual(rangeIds(['a', 'b'], 'gone', 'b'), ['b'])
  })

  it('a click inside another card adds the card next to the selected one', () => {
    const layout = page(stack('row', stack('one', text('a')), stack('two', stack('inner', text('b')))))
    assert.equal(blockToAdd(layout, 'one', 'b'), 'two')
    assert.equal(blockToAdd(layout, 'a', 'b'), 'b')
    assert.equal(blockToAdd(layout, null, 'b'), 'b')
  })
})

describe('operations on a selection', () => {
  const layout = page(text('a'), text('b'), text('c'), text('d'), stack('s', text('x'), text('y')))

  it('a group drop keeps the order, whichever block was dragged', () => {
    // Final positions for the dragged block alone, as a drop gives them.
    for (const lead of ['a', 'b']) assert.equal(after(layout, opsOf(moveGroupOps(layout, blocks, ['a', 'b'], lead, { parentId: 's', slot: 'children', index: 1 }))), 'c d s(x a b y)', lead)
    assert.equal(after(layout, opsOf(moveGroupOps(layout, blocks, ['a', 'c'], 'a', { parentId: null, index: 3 }))), 'b d a c s(x y)')
    assert.equal(after(layout, opsOf(moveGroupOps(layout, blocks, ['a', 'c'], 'c', { parentId: null, index: 3 }))), 'b d a c s(x y)')
    assert.equal(after(layout, opsOf(moveGroupOps(layout, blocks, ['c', 'x'], 'x', { parentId: null, index: 0 }))), 'c x a b d s(y)')
    assert.equal(moveGroupOps(layout, blocks, ['a', 's'], 'a', { parentId: 's', slot: 'children', index: 0 }).ok, false)
  })

  it('moves by one place, and neighbours stay together at the edge', () => {
    assert.equal(after(layout, shiftOps(layout, ['b', 'c'], -1)), 'b c a d s(x y)')
    assert.equal(after(layout, shiftOps(layout, ['b', 'c'], 1)), 'a d b c s(x y)')
    assert.deepEqual(shiftOps(layout, ['a', 'b'], -1), [])
  })

  it('groups in a container and takes it away again', () => {
    const grouped = applyOperations(layout, opsOf(wrapOps(layout, blocks, ['b', 'd', 'x'], stack('g'), 'children')))
    assert.ok(grouped.ok)
    assert.equal(tree(grouped.layout.blocks), 'a g(b d x) c s(y)')
    assert.equal(after(grouped.layout, opsOf(unwrapOps(grouped.layout, blocks, 'g'))), 'a b d x c s(y)')
    assert.equal(unwrapOps(layout, blocks, 'a').ok, false)
    const items = page(stack('s', { id: 'i', type: 'item' }))
    assert.equal(unwrapOps(items, blocks, 's').ok, false, 'the block inside may not leave its container')
  })

  it('makes the same class change on other classes', () => {
    assert.equal(sameClassChange('p-4 text-lg', 'p-8 text-lg underline')('p-4 flex'), 'flex p-8 underline')
  })
})

describe('the store', () => {
  it('selects several blocks, drops deleted ones, and undo brings the selection back', () => {
    const store = createEditorStore(page(text('a'), text('b'), text('c')))
    store.select('a')
    store.toggleSelected('b')
    store.toggleSelected('c')
    assert.deepEqual([store.getState().alsoSelected, store.getState().selectedId], [['a', 'b'], 'c'])
    store.toggleSelected('a')
    store.apply([{ type: 'remove', id: 'b' }, { type: 'remove', id: 'c' }], { select: null })
    assert.deepEqual([store.getState().alsoSelected, store.getState().selectedId], [[], null])
    store.undo()
    assert.deepEqual([store.getState().alsoSelected, store.getState().selectedId], [['b'], 'c'])
    store.apply({ type: 'remove', id: 'c' })
    assert.deepEqual([store.getState().alsoSelected, store.getState().selectedId], [[], 'b'])
    store.select('a')
    assert.deepEqual(store.getState().alsoSelected, [])
  })
})

describe('several blocks', () => {
  it('shows a value only when every block has it', () => {
    const at = { breakpoint: 'base', state: 'default' } as const
    const reader = sharedReader(['p-4 text-lg', 'p-4 text-sm', 'p-4 -mt-2'].map((c) => createReader(c, at, FALLBACK_TOKENS)))
    assert.equal(reader.get('padding')?.value, '4')
    assert.equal(reader.mixed?.('padding'), false)
    assert.equal(reader.get('font-size'), null)
    assert.equal(reader.mixed?.('margin-top'), true)
    assert.equal(reader.mixed?.('gap'), false)
  })
})
