import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { placeholderStyle } from './placeholder'

describe('placeholderStyle', () => {
  test('keeps the whole box without classes', () => {
    const style = placeholderStyle(undefined)
    assert.equal(style.display, 'flex')
    assert.equal(style.minHeight, 96)
    assert.ok(style.background)
  })

  test('leaves out what the block’s classes set, at any screen size or state', () => {
    const style = placeholderStyle('bg-muted rounded-xl hidden md:block hover:text-primary-500 builder-css')
    assert.equal(style.background, undefined)
    assert.equal(style.borderRadius, undefined)
    assert.equal(style.display, undefined)
    assert.equal(style.color, undefined)
    // Not set by a class: stays.
    assert.ok(style.border)
    assert.equal(style.minHeight, 96)
  })

  test('tells text sizes and alignments from text colours', () => {
    const sized = placeholderStyle('text-2xl text-center')
    assert.equal(sized.font, undefined)
    assert.ok(sized.color)
    assert.equal(placeholderStyle('text-[#333]').color, undefined)
  })

  test('replaces the minimum size only with a fixed size', () => {
    assert.equal(placeholderStyle('h-full w-full').minHeight, 96)
    assert.equal(placeholderStyle('h-full w-full').minWidth, 96)
    assert.equal(placeholderStyle('size-8').minHeight, undefined)
    assert.equal(placeholderStyle('h-[200px] min-w-0').minHeight, undefined)
    assert.equal(placeholderStyle('h-[200px] min-w-0').minWidth, undefined)
  })

  test('drops an extra style that a class sets too', () => {
    assert.equal(placeholderStyle('w-full', { aspectRatio: '16 / 9' }).aspectRatio, '16 / 9')
    assert.equal(placeholderStyle('aspect-square', { aspectRatio: '16 / 9' }).aspectRatio, undefined)
  })

  test('reads important marks and arbitrary values', () => {
    assert.equal(placeholderStyle('!bg-white').background, undefined)
    assert.equal(placeholderStyle('md:bg-[url(https://x.test/a.png)]').background, undefined)
  })
})
