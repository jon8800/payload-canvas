import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pinAt, pinTopValue, setPin } from './pin'
import { BASE_VARIANT, type Variant } from './types'

const lg: Variant = { breakpoint: 'lg', state: 'default' }

describe('pin while the parent scrolls', () => {
  it('pins with sticky, a top and self-start, keeping the other classes', () => {
    assert.equal(setPin('flex gap-4', BASE_VARIANT, { top: '0' }), 'flex gap-4 sticky top-0 self-start')
    assert.equal(setPin('grid', BASE_VARIANT, { top: pinTopValue('calc(var(--bar-h) + 5vh)') }), 'grid sticky top-[calc(var(--bar-h)_+_5vh)] self-start')
  })

  it('pins at one breakpoint only, so phones do not pin', () => {
    const className = setPin('p-4', lg, { top: pinTopValue('--bar-h') })
    assert.equal(className, 'p-4 lg:sticky lg:top-[var(--bar-h)] lg:self-start')
    assert.deepEqual(pinAt(className, BASE_VARIANT), { pinned: false, set: false, top: null })
    const at = pinAt(className, lg)
    assert.equal(at.pinned, true)
    assert.equal(at.set, true)
    assert.equal(at.top?.value, '[var(--bar-h)]')
    // A wider breakpoint inherits the pin.
    const xl = pinAt(className, { breakpoint: 'xl', state: 'default' })
    assert.equal(xl.pinned, true)
    assert.equal(xl.set, false)
  })

  it('unpins: removes its classes, or ends an inherited pin with static and self-auto', () => {
    assert.equal(setPin('p-4 sticky top-24 self-start', BASE_VARIANT, null), 'p-4')
    assert.equal(setPin('sticky top-24 self-start', lg, null), 'sticky top-24 self-start lg:static lg:self-auto')
    assert.equal(pinAt('sticky top-24 self-start lg:static lg:self-auto', lg).pinned, false)
  })

  it('reads typed tops: steps, variables, lengths and expressions', () => {
    assert.equal(pinTopValue(''), '0')
    assert.equal(pinTopValue('24'), '24')
    assert.equal(pinTopValue('5rem'), '[5rem]')
    assert.equal(pinTopValue('--bar-h'), '[var(--bar-h)]')
    assert.equal(pinTopValue('var(--bar-h)'), '[var(--bar-h)]')
    assert.equal(pinTopValue('[10vh]'), '[10vh]')
  })
})
