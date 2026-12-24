import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { defaultBlocks } from '../blocks'
import { contentModeProblem } from '../core/contentMode'
import { applyOperations } from '../core/operations'
import { findBlock, normalizeLayout } from '../core/tree'
import type { Block, Layout, Operation } from '../core/types'
import { validateLayout } from '../core/validate'
import { formBlocks } from '../forms'
import { abTestBlocks } from './blocks'
import { addVersionOps, findVersion, pickVersionOps, removeVersionOps, splitOps, wrapInTestOps, type AbOps } from './ops'
import { abTestKey, abTestsOf, abVersions, splitOf } from './shared'

const blocks = [...defaultBlocks(), ...formBlocks(), ...abTestBlocks({ linkCollections: ['pages'] })]
const heading = (id: string, text: string, rest: Partial<Block> = {}): Block => ({ id, type: 'heading', props: { text, level: '2' }, ...rest })
const layout: Layout = normalizeLayout({
  version: 1,
  blocks: [
    heading('intro', 'Hello'),
    { id: 'hero', type: 'stack', className: 'flex', attrs: { id: 'top' }, slots: { children: [heading('h', 'Buy now', { attrs: { id: 'buy' } }), { id: 'cta', type: 'button', props: { label: 'Go' } }] } },
    { id: 'tabs', type: 'tabs', slots: { tabs: [{ id: 't1', type: 'tab' }, { id: 't2', type: 'tab' }] } },
    { id: 'form', type: 'form', props: { mode: 'build' }, slots: { children: [heading('fh', 'Your details')] } },
  ],
})

function run(from: Layout, result: AbOps): { layout: Layout; inverse: Operation[]; testId: string; versionId: string } {
  assert.ok(result.ok, result.ok ? '' : result.error)
  const applied = applyOperations(from, result.ops, { blocks })
  assert.ok(applied.ok, applied.ok ? '' : applied.error)
  return { layout: applied.layout, inverse: applied.inverse, testId: result.testId, versionId: result.versionId }
}
const undo = (from: Layout, inverse: Operation[]) => {
  const back = applyOperations(from, inverse, { blocks })
  assert.ok(back.ok)
  return back.layout
}

describe('wrapInTestOps', () => {
  it('keeps the block as version A and copies it as version B, in one undo step', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero'], { name: 'Hero' }))
    const test = findBlock(made.layout, made.testId)!
    assert.equal(made.layout.blocks[1], test)
    const [a, b] = abVersions(test)
    assert.equal(a!.slots!.children![0], findBlock(made.layout, 'hero'))
    const copy = b!.slots!.children![0]!
    assert.equal(copy.className, 'flex')
    assert.notEqual(copy.id, 'hero')
    assert.equal(copy.attrs, undefined, 'an HTML id is unique on the page')
    assert.equal(b!.id, made.versionId)
    assert.deepEqual(splitOf(abVersions(test)), [50, 50])
    assert.deepEqual(validateLayout(made.layout, blocks).filter((e) => e.blockId === made.testId), [])
    assert.deepEqual(undo(made.layout, made.inverse), layout)
  })
  it('takes several blocks next to each other, in any order', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero', 'intro']))
    assert.deepEqual(abVersions(findBlock(made.layout, made.testId)!)[0]!.slots!.children!.map((b) => b.id), ['intro', 'hero'])
    assert.equal(made.layout.blocks.length, 3)
  })
  it('refuses, with a reason, what cannot be tested', () => {
    const refused = (ids: string[], message: RegExp, from = layout) => {
      const result = wrapInTestOps(from, blocks, ids)
      assert.ok(!result.ok)
      assert.match(result.error, message)
    }
    refused(['intro', 'tabs'], /next to each other/)
    refused(['intro', 'cta'], /next to each other/)
    refused(['t1'], /block around it/)
    refused(['fh'], /whole form/)
    refused([], /Pick a block/)
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    refused(['h'], /inside a test already/, made.layout)
    refused([made.testId], /./, made.layout)
    refused(['intro', made.testId], /./, made.layout)
  })
  it('is a design change: content mode refuses it', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    assert.match(contentModeProblem(layout, made.layout, blocks) ?? '', /In content mode/)
    const started = applyOperations(made.layout, [{ type: 'update', id: made.testId, props: { status: 'running' } }])
    assert.ok(started.ok)
    assert.match(contentModeProblem(made.layout, started.layout, blocks) ?? '', /settings of/)
    const edited = applyOperations(made.layout, [{ type: 'update', id: 'h', props: { text: 'New text' } }])
    assert.ok(edited.ok)
    assert.equal(contentModeProblem(made.layout, edited.layout, blocks), null, 'texts inside a version stay editable')
  })
})

describe('versions', () => {
  it('adds and removes versions within the limits', () => {
    let made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    const withGoal = applyOperations(made.layout, [{ type: 'update', id: made.testId, props: { goal: 'block', goalBlocks: ['cta'] } }])
    assert.ok(withGoal.ok)
    const { testId } = made
    made = run(withGoal.layout, addVersionOps(withGoal.layout, blocks, testId, { from: abVersions(findBlock(withGoal.layout, testId)!)[0]!.id }))
    const goals = findBlock(made.layout, testId)!.props!.goalBlocks as string[]
    assert.equal(goals.length, 2, 'the copy of the chosen button counts too')
    made = run(made.layout, addVersionOps(made.layout, blocks, testId))
    assert.equal(addVersionOps(made.layout, blocks, testId).ok, false)
    const removed = run(made.layout, removeVersionOps(made.layout, testId, made.versionId))
    assert.equal(abVersions(findBlock(removed.layout, testId)!).length, 3)
  })
  it('stores the split', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    const test = findBlock(made.layout, made.testId)!
    assert.deepEqual(splitOps(test, [50, 50]), [])
    const applied = applyOperations(made.layout, splitOps(test, [70, 30]))
    assert.ok(applied.ok)
    assert.deepEqual(splitOf(abVersions(findBlock(applied.layout, made.testId)!)), [70, 30])
  })
  it('finds a version by letter, id or name', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    const test = findBlock(made.layout, made.testId)!
    for (const value of ['B', 'b', 'Version B', made.versionId]) assert.equal(findVersion(test, value)?.id, made.versionId)
    assert.equal(findVersion(test, 'C'), undefined)
  })
})

describe('pickVersionOps', () => {
  it('puts the version in the place of the test, and undo brings the test back', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero']))
    const copy = abVersions(findBlock(made.layout, made.testId)!)[1]!.slots!.children![0]!
    const picked = run(made.layout, pickVersionOps(made.layout, blocks, made.testId, made.versionId))
    assert.deepEqual(picked.layout.blocks.map((b) => b.id), ['intro', copy.id, 'tabs', 'form'])
    assert.equal(picked.layout.blocks[1]!.attrs?.id, 'top', 'links to #top keep working')
    assert.deepEqual(undo(picked.layout, picked.inverse), made.layout)
  })
  it('gives back the original layout for version A', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['intro', 'hero']))
    const a = abVersions(findBlock(made.layout, made.testId)!)[0]!
    assert.deepEqual(run(made.layout, pickVersionOps(made.layout, blocks, made.testId, a.id)).layout, layout)
  })
})

describe('the test a layout describes', () => {
  it('names versions by letter and ignores the key of another block', () => {
    const made = run(layout, wrapInTestOps(layout, blocks, ['hero'], { name: 'Hero' }))
    const [info] = abTestsOf(made.layout)
    assert.deepEqual(info!.versions.map((v) => v.label), ['Version A', 'Version B'])
    assert.equal(info!.name, 'Hero')
    assert.equal(abTestKey({ id: 'x', props: { key: 'x-1' } }), 'x-1')
    assert.equal(abTestKey({ id: 'y', props: { key: 'x-1' } }), 'y')
  })
})
