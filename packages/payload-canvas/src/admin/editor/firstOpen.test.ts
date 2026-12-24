import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Block, Layout } from '../../core/types'
import { firstOpenCollapsed, LONG_PAGE_BLOCKS } from './firstOpen'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
}
const page = (sections: number, texts: number): Layout => ({
  version: 1,
  blocks: Array.from({ length: sections }, (_, i): Block => ({ id: `s${i}`, type: 'stack', slots: { children: Array.from({ length: texts }, (_unused, j): Block => ({ id: `s${i}t${j}`, type: 'text' })) } })),
})

describe('firstOpenCollapsed', () => {
  it('closes the sections of a long page once', () => {
    const storage = memory()
    assert.deepEqual([...(firstOpenCollapsed('pages:1', page(4, LONG_PAGE_BLOCKS / 4), storage) ?? [])], ['s0', 's1', 's2', 's3'])
    assert.equal(firstOpenCollapsed('pages:1', page(4, 20), storage), null)
    assert.notEqual(firstOpenCollapsed('pages:2', page(4, 20), storage), null)
  })
  it('leaves a short page open, also when it grows later', () => {
    const storage = memory()
    assert.equal(firstOpenCollapsed('pages:1', page(2, 3), storage), null)
    assert.equal(firstOpenCollapsed('pages:1', page(9, 9), storage), null)
  })
  it('changes nothing when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => undefined,
    }
    assert.equal(firstOpenCollapsed('pages:1', page(9, 9), blocked), null)
  })
})
