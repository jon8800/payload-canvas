import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CanvasMeasurement } from '../../core/types'
import { blockRect, blockRects, slotRect } from './measured'

const rect = (y: number, height = 10) => ({ x: 0, y, width: 100, height })

const m: CanvasMeasurement = {
  blocks: [
    { id: 'a', rect: rect(0) },
    // A hidden copy first, then the shown one: the shown one counts.
    { id: 'b', rect: { x: 0, y: 0, width: 0, height: 0 } },
    { id: 'b', rect: rect(20) },
    { id: 'b', rect: rect(40) },
  ],
  slots: [{ ownerId: 'a', slot: 'children', rect: rect(0), axis: 'y', empty: false }],
  rootAxis: 'y',
  viewport: { width: 100, height: 100 },
  scroll: { x: 0, y: 0 },
  documentHeight: 100,
}

describe('measured', () => {
  it('finds block rects by id, the first one with a size', () => {
    assert.deepEqual(blockRect(m, 'a'), rect(0))
    assert.deepEqual(blockRect(m, 'b'), rect(20))
    assert.equal(blockRect(m, 'x'), undefined)
    assert.equal(blockRect(m, null), undefined)
    assert.equal(blockRect(null, 'a'), undefined)
  })

  it('builds the map once per measurement', () => {
    assert.equal(blockRects(m), blockRects(m))
    assert.notEqual(blockRects(m), blockRects({ ...m }))
  })

  it('finds slots by owner and name', () => {
    assert.equal(slotRect(m, 'a', 'children')?.axis, 'y')
    assert.equal(slotRect(m, 'a', 'other'), undefined)
  })
})
