import assert from 'node:assert/strict'
import { test } from 'node:test'

import { displayValue, hiddenRanges, setHiddenOn } from './screenHide'

test('hiding on desktops adds lg:hidden and nothing else', () => {
  assert.equal(setHiddenOn('p-4', 'desktop', true), 'p-4 lg:hidden')
  assert.deepEqual(hiddenRanges('p-4 lg:hidden'), { phone: false, tablet: false, desktop: true })
  assert.equal(setHiddenOn('p-4 lg:hidden', 'desktop', false), 'p-4')
})

test('hiding on phones keeps the display the block has on larger screens', () => {
  assert.equal(setHiddenOn('flex gap-4', 'phone', true), 'hidden gap-4 md:flex')
  assert.deepEqual(hiddenRanges('hidden gap-4 md:flex'), { phone: true, tablet: false, desktop: false })
  // Showing it again brings the display back where it was.
  assert.equal(setHiddenOn('hidden gap-4 md:flex', 'phone', false), 'flex gap-4')
})

test('without a display class, the block shows again with its own display', () => {
  assert.equal(setHiddenOn('p-4', 'phone', true, { shownDisplay: 'block' }), 'p-4 hidden md:block')
  assert.equal(setHiddenOn('p-4', 'tablet', true, { shownDisplay: 'inline-flex' }), 'p-4 md:hidden lg:inline-flex')
  // A computed display the Styles panel has no value for, or none, gives block.
  assert.equal(displayValue('list-item'), 'block')
  assert.equal(displayValue('none'), 'block')
  assert.equal(displayValue('grid'), 'grid')
})

test('ranges combine, and Display classes the Styles panel wrote stay valid', () => {
  const both = setHiddenOn(setHiddenOn('grid', 'phone', true), 'desktop', true)
  assert.equal(both, 'hidden md:grid lg:hidden')
  assert.deepEqual(hiddenRanges(both), { phone: true, tablet: false, desktop: true })
  // Hiding the tablet range too hides it everywhere with one class.
  assert.equal(setHiddenOn(both, 'tablet', true), 'hidden')
  // A block hidden from md up is hidden on tablets and desktops.
  assert.deepEqual(hiddenRanges('flex md:hidden'), { phone: false, tablet: true, desktop: true })
  assert.equal(setHiddenOn('flex md:hidden', 'tablet', false), 'flex lg:hidden')
})

test('hover classes and other variants are left alone', () => {
  assert.equal(setHiddenOn('flex hover:grid', 'phone', true), 'hidden hover:grid md:flex')
  // Only sm hidden is not "hidden on phones": the base breakpoint still shows it.
  assert.deepEqual(hiddenRanges('sm:hidden md:block'), { phone: false, tablet: false, desktop: false })
  // The order of classes does not matter to Tailwind; a new class goes at the end.
  assert.equal(setHiddenOn('sm:hidden md:block', 'phone', true), 'md:block hidden')
})
