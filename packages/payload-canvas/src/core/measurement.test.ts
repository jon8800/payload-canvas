import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { scrollMeasurement } from './measurement'
import type { CanvasMeasurement } from './types'

const rect = (y: number) => ({ x: 0, y, width: 100, height: 20 })
const base: CanvasMeasurement = {
  blocks: [{ id: 'a', rect: rect(0), layer: 0 }],
  slots: [{ ownerId: 'a', slot: 'children', rect: rect(330), axis: 'y', empty: false }],
  rootAxis: 'y',
  root: rect(10),
  regions: [{ name: 'hero', rect: rect(5) }],
  viewport: { width: 100, height: 100 },
  scroll: { x: 0, y: 0 },
  documentHeight: 1000,
}

describe('scrollMeasurement', () => {
  it('moves every rect by the scroll and keeps the rest', () => {
    const moved = scrollMeasurement(base, { x: 0, y: 50 })
    assert.deepEqual(moved.blocks[0], { id: 'a', rect: rect(-50), layer: 0 })
    assert.equal(moved.slots[0]!.rect.y, 280)
    assert.equal(moved.root!.y, -40)
    assert.equal(moved.regions![0]!.rect.y, -45)
    assert.deepEqual(moved.scroll, { x: 0, y: 50 })
  })
  it('gives the same measurement for the same scroll', () => {
    assert.equal(scrollMeasurement(base, { x: 0, y: 0 }), base)
  })
})
