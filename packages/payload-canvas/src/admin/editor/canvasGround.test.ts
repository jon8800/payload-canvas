import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CANVAS_LOADING, canvasLoadStep, groundScheme, groundVariables, parseGround } from './canvasGround'

const ground = { background: 'rgb(0, 54, 59)', color: 'rgb(230, 240, 240)', scheme: 'dark' }

test('a stored ground reads back; anything else is null', () => {
  assert.deepEqual(parseGround(JSON.stringify(ground)), ground)
  for (const text of [null, '', 'nope', '{}', '{"background":1,"color":"","scheme":""}', 'null']) assert.equal(parseGround(text), null, String(text))
})

test('the frame gets the ground as variables, and unsafe values are left out', () => {
  assert.deepEqual(groundVariables(ground), { '--be-canvas-ground': 'rgb(0, 54, 59)', '--be-canvas-ink': 'rgb(230, 240, 240)' })
  assert.deepEqual(groundVariables({ background: 'red; display: none', color: '', scheme: 'normal' }), {})
  assert.deepEqual(groundVariables(null), {})
  assert.equal(groundScheme(ground), 'dark')
  assert.equal(groundScheme({ ...ground, scheme: 'dark; x' }), undefined)
})

test('the loading state ends when the canvas paints or reports an error, and starts again on a new page load', () => {
  let state = canvasLoadStep(CANVAS_LOADING, { type: 'ready', load: 1 })
  assert.deepEqual(state, { load: 1, shown: false })
  // `ready` repeats with the same load until the canvas has its data: no change.
  assert.equal(canvasLoadStep(state, { type: 'ready', load: 1 }), state)
  state = canvasLoadStep(state, { type: 'painted' })
  assert.deepEqual(state, { load: 1, shown: true })
  // The same load again (a hot reload of the canvas's code keeps the page): it stays shown.
  assert.equal(canvasLoadStep(state, { type: 'ready', load: 1 }), state)
  // A new page load in the iframe.
  state = canvasLoadStep(state, { type: 'ready', load: 2 })
  assert.deepEqual(state, { load: 2, shown: false })
  assert.deepEqual(canvasLoadStep(state, { type: 'error' }), { load: 2, shown: true })
  // Other messages change nothing.
  assert.equal(canvasLoadStep(state, { type: 'measure' }), state)
})
