import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { breakpointWidths, withFallback } from '../styles/tokens'
import { screenSizeAt } from './screenSize'

const widths = breakpointWidths(withFallback(null))

describe('screenSizeAt', () => {
  it('names the screen size in the Styles panel words, with where it starts', () => {
    assert.deepEqual(screenSizeAt(widths, 1280), { breakpoint: 'xl', name: 'Desktop', hint: 'The canvas shows the Desktop styles (1280 px and up).' })
    assert.equal(screenSizeAt(widths, 800)?.name, 'Tablet')
    assert.equal(screenSizeAt(widths, 1600)?.name, 'Wide screen')
  })

  it('says that only the styles for all screens apply below the first breakpoint', () => {
    const size = screenSizeAt(widths, 390)
    assert.equal(size?.name, 'All screens')
    assert.equal(size?.hint, 'The canvas shows the styles for all screens: no larger screen size starts at 390 px.')
  })

  it('is null while the width is unknown', () => {
    assert.equal(screenSizeAt(widths, 0), null)
  })
})
