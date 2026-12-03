import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { CanvasMeasurement } from '../../../core/types'
import { partAt, partRect, samePart } from './select'

const rect = (y: number, height: number) => ({ x: 0, y, width: 800, height })
const measurement: CanvasMeasurement = {
  blocks: [],
  slots: [],
  rootAxis: 'y',
  root: rect(100, 500),
  regions: [],
  parts: [
    { collection: 'template-parts', id: '1', label: 'Header', rect: rect(0, 100) },
    { collection: 'template-parts', id: '2', label: 'Footer', rect: rect(600, 200) },
    { collection: 'template-parts', id: '2', label: 'Footer', rect: rect(600, 50) },
  ],
  viewport: { width: 800, height: 900 },
  scroll: { x: 0, y: 0 },
  documentHeight: 900,
}

test('partAt finds the part under the point, never inside the layout', () => {
  assert.deepEqual(partAt(measurement, { x: 10, y: 20 }), { collection: 'template-parts', id: '1', label: 'Header' })
  assert.equal(partAt(measurement, { x: 10, y: 300 }), null)
  assert.deepEqual(partAt(measurement, { x: 10, y: 700 })?.label, 'Footer')
  assert.equal(partAt({ ...measurement, parts: undefined }, { x: 10, y: 20 }), null)
})

test('partRect takes the largest box of the part; samePart compares collection and id', () => {
  assert.deepEqual(partRect(measurement.parts, { collection: 'template-parts', id: '2', label: 'Footer' }), rect(600, 200))
  assert.equal(partRect(measurement.parts, null), null)
  assert.ok(samePart({ collection: 'a', id: '1', label: 'A' }, { collection: 'a', id: '1', label: 'Other' }))
  assert.ok(!samePart({ collection: 'a', id: '1', label: 'A' }, { collection: 'a', id: '2', label: 'A' }))
})
