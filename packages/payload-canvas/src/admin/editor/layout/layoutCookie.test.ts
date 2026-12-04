import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DEFAULT_LAYOUT, layoutCookieValue, layoutStyle, parseLayoutCookie } from './layoutCookie'

describe('layout cookie', () => {
  it('reads back what it writes', () => {
    const layout = { sizes: { left: 344, right: 448 }, hidden: { left: false, right: true } }
    assert.deepEqual(parseLayoutCookie(layoutCookieValue(layout)), layout)
  })

  it('keeps sizes inside each panel’s limits', () => {
    assert.deepEqual(parseLayoutCookie(encodeURIComponent('{"left":10,"right":9999}')).sizes, { left: 200, right: 600 })
  })

  it('gives the default layout for a missing or broken cookie', () => {
    assert.deepEqual(parseLayoutCookie(undefined), DEFAULT_LAYOUT)
    assert.deepEqual(parseLayoutCookie('%7B'), DEFAULT_LAYOUT)
    assert.deepEqual(parseLayoutCookie('"left"'), DEFAULT_LAYOUT)
  })

  it('puts the sizes in the stylesheet’s CSS variables', () => {
    assert.deepEqual(layoutStyle({ sizes: { left: 320 }, hidden: DEFAULT_LAYOUT.hidden }), { '--be-left-width': '320px' })
    assert.deepEqual(layoutStyle(DEFAULT_LAYOUT), {})
  })
})
