import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Variant } from '../../core'
import { activeChoice, chooseScreen, choiceForBreakpoint, choiceTooltip, choiceWidth, resizeCanvas, SCREEN_CHOICES } from './screens'

const widths = { base: 0, sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 } as const
const choice = (id: string) => SCREEN_CHOICES.find((c) => c.id === id)!

function fakeStore() {
  const calls: { width?: number | null; variant?: Variant }[] = []
  return {
    calls,
    setCanvasWidth: (width: number | null) => calls.push({ width }),
    setVariant: (variant: Variant) => calls.push({ variant }),
  }
}

describe('screen choices', () => {
  it('size the canvas: All screens fills the space, Phone is phone wide, the others start at their size', () => {
    assert.equal(choiceWidth(choice('all'), widths), null)
    assert.equal(choiceWidth(choice('phone'), widths), 390)
    assert.equal(choiceWidth(choice('md'), widths), 768)
    assert.equal(choiceWidth(choice('2xl'), widths), 1536)
  })

  it('press the styled size; the base styles press All screens while the canvas fills the space', () => {
    assert.equal(activeChoice('base', null), 'all')
    assert.equal(activeChoice('base', 390), 'phone')
    assert.equal(activeChoice('base', 500), 'phone')
    assert.equal(activeChoice('lg', 1024), 'lg')
    assert.equal(choiceForBreakpoint('base'), 'all')
    assert.equal(choiceForBreakpoint('xl'), 'xl')
  })

  it('a choice sets the canvas width and the styled size, and keeps the state', () => {
    const store = fakeStore()
    chooseScreen(store, { breakpoint: 'base', state: 'hover' }, widths, 'md')
    assert.deepEqual(store.calls, [{ width: 768 }, { variant: { breakpoint: 'md', state: 'hover' } }])
  })

  it('a custom width styles the size that starts at that width', () => {
    const store = fakeStore()
    resizeCanvas(store, { breakpoint: 'xl', state: 'default' }, widths, 900)
    assert.deepEqual(store.calls, [{ width: 900 }, { variant: { breakpoint: 'md', state: 'default' } }])
    const narrow = fakeStore()
    resizeCanvas(narrow, { breakpoint: 'md', state: 'default' }, widths, 500)
    assert.deepEqual(narrow.calls.at(-1), { variant: { breakpoint: 'base', state: 'default' } })
  })

  it('tooltips say what a choice styles, and All screens says what the canvas shows', () => {
    assert.match(choiceTooltip(choice('all'), widths, 1400), /every size.*Desktop layout/)
    assert.match(choiceTooltip(choice('md'), widths, 0), /^Tablet, 768 px and up/)
  })
})
