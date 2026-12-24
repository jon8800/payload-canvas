import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Block } from '../types'
import { getStyleValue, setStyleValue } from './edit'
import { hoverGroupChanges, isHoverGroup, isSmooth, withHoverGroup, withSmooth } from './group'
import { parseVariant, variantPrefix } from './parse'

describe('parent hover', () => {
  it('is a state the class model reads and writes', () => {
    const variant = { breakpoint: 'md', state: 'group-hover' } as const
    assert.deepEqual(parseVariant(['group-hover', 'md']), variant)
    assert.equal(variantPrefix(variant), 'md:group-hover:')
    const next = setStyleValue('text-ink hover:text-red-500', 'text-color', variant, 'blue-500')
    assert.equal(next, 'text-ink hover:text-red-500 md:group-hover:text-blue-500')
    assert.equal(getStyleValue(next, 'text-color', variant)?.source, 'set')
    // Never inherited from "On hover": they are different pointers.
    assert.equal(getStyleValue('hover:text-red-500', 'text-color', variant), null)
    // A named group stays untouched text.
    assert.equal(parseVariant(['group-hover/card']), null)
    assert.equal(setStyleValue('group-hover/card:p-4', 'padding', { breakpoint: 'base', state: 'group-hover' }, null), 'group-hover/card:p-4')
  })

  it('marks the chosen block, and unmarks one nobody needs any more', () => {
    const icon: Block = { id: 'icon', type: 'icon', className: 'group-hover:p-2' }
    const row: Block = { id: 'row', type: 'stack', className: 'group flex', slots: { children: [icon] } }
    const card: Block = { id: 'card', type: 'stack', className: 'p-4', slots: { children: [row] } }
    assert.deepEqual(hoverGroupChanges([card, row], 'icon', 'card'), [{ id: 'card', className: 'group p-4' }, { id: 'row', className: 'flex' }])
    const busy: Block = { ...row, slots: { children: [icon, { id: 'other', type: 'text', className: 'md:group-hover:underline' }] } }
    assert.deepEqual(hoverGroupChanges([card, busy], 'icon', 'card'), [{ id: 'card', className: 'group p-4' }])
    assert.deepEqual(hoverGroupChanges([card, row], 'icon', 'row'), [])
    assert.equal(isHoverGroup('group-hover:p-2'), false)
    assert.equal(withHoverGroup('group p-2', false), 'p-2')
  })

  it('turns the smooth change on and off without touching other classes', () => {
    assert.equal(withSmooth('p-4 hover:p-6', true), 'p-4 hover:p-6 transition duration-200 ease-out')
    assert.equal(withSmooth('p-4 transition-colors duration-500 hover:p-6', false), 'p-4 hover:p-6')
    assert.equal(isSmooth('transition-none'), false)
    assert.equal(isSmooth('transition-colors'), true)
  })
})
