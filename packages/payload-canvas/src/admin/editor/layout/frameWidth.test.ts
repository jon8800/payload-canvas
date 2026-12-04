import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DESKTOP_WIDTH, MIN_CANVAS_WIDTH } from '../styles/viewport'
import { fillsStage, frameLayout, resizedWidth } from './frameWidth'

describe('frameLayout', () => {
  it('fluid fills a stage at least as wide as the desktop, at 100 %', () => {
    assert.deepEqual(frameLayout(null, 1500, 'fit'), { width: 1500, fit: 1, zoom: 1, fills: true })
    assert.deepEqual(frameLayout(null, DESKTOP_WIDTH, 0.5), { width: DESKTOP_WIDTH, fit: 1, zoom: 1, fills: true })
  })

  it('fluid on a narrower stage shows the desktop width, zoomed out to fit', () => {
    const layout = frameLayout(null, 473, 'fit')
    assert.equal(layout.width, DESKTOP_WIDTH)
    assert.equal(layout.fills, false)
    assert.equal(layout.zoom, 473 / DESKTOP_WIDTH)
    assert.equal(layout.fit, layout.zoom)
  })

  it('keeps a fixed zoom on the scaled desktop', () => {
    const layout = frameLayout(null, 640, 0.75)
    assert.equal(layout.zoom, 0.75)
    assert.equal(layout.fit, 0.5)
  })

  it('fills while the stage is not measured yet', () => {
    assert.deepEqual(frameLayout(null, 0, 'fit'), { width: 0, fit: 1, zoom: 1, fills: true })
    assert.equal(fillsStage(null, 0), true)
  })

  it('a device width zooms out only when it is wider than the stage', () => {
    assert.deepEqual(frameLayout(390, 473, 'fit'), { width: 390, fit: 1, zoom: 1, fills: false })
    assert.equal(frameLayout(1440, 720, 'fit').zoom, 0.5)
    assert.equal(frameLayout(1440, 720, 1).zoom, 1)
    assert.deepEqual(frameLayout(768, 0, 'fit'), { width: 768, fit: 1, zoom: 1, fills: false })
    assert.equal(fillsStage(768, 2000), false)
  })
})

describe('resizedWidth', () => {
  const start = { width: 800, zoom: 1, side: 1 as const, space: 1200 }

  it('moves both edges: the width changes by twice the pointer distance', () => {
    assert.equal(resizedWidth(start, 50), 900)
    assert.equal(resizedWidth({ ...start, side: -1 }, 50), 700)
    assert.equal(resizedWidth({ ...start, side: -1 }, -50), 900)
  })

  it('counts screen pixels at the zoom', () => {
    assert.equal(resizedWidth({ ...start, zoom: 0.5 }, 50), 1000)
  })

  it('stays between the smallest width and the stage', () => {
    assert.equal(resizedWidth(start, -1000), MIN_CANVAS_WIDTH)
    assert.equal(resizedWidth(start, 1000), 1200)
    assert.equal(resizedWidth({ ...start, zoom: 0.5 }, 1000), 2400)
  })

  it('snaps to the nearest width in reach', () => {
    assert.equal(resizedWidth(start, -10, [768, 1024]), 768)
    assert.equal(resizedWidth(start, -40, [768]), 720)
    assert.equal(resizedWidth(start, 100, [1024, 1280]), 1024)
  })

  it('never snaps past the stage', () => {
    assert.equal(resizedWidth({ ...start, space: 1270 }, 230, [1280]), 1260)
  })
})
