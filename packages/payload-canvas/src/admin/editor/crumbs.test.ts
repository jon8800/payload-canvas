import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { collapsePath } from './crumbs'

describe('collapsePath', () => {
  it('shows a short path in full', () => {
    assert.deepEqual(collapsePath([]), { head: [], hidden: [], tail: [] })
    assert.deepEqual(collapsePath(['a', 'b', 'c', 'd']), { head: ['a', 'b', 'c', 'd'], hidden: [], tail: [] })
  })

  it('keeps the first item and the last two of a long path', () => {
    assert.deepEqual(collapsePath(['a', 'b', 'c', 'd', 'e']), { head: ['a'], hidden: ['b', 'c'], tail: ['d', 'e'] })
    const deep = Array.from({ length: 13 }, (_, i) => i)
    const parts = collapsePath(deep)
    assert.deepEqual(parts.head, [0])
    assert.deepEqual(parts.tail, [11, 12])
    assert.equal(parts.hidden.length, 10)
  })
})
