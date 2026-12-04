import assert from 'node:assert/strict'
import { test } from 'node:test'

import { groundOf, isTransparentColor } from './ground'

test('transparent colors paint nothing', () => {
  for (const color of ['', 'transparent', 'rgba(0, 0, 0, 0)', 'rgb(0 0 0 / 0)', 'color(srgb 1 1 1 / 0%)']) assert.equal(isTransparentColor(color), true, color)
  for (const color of ['rgb(0, 54, 59)', 'rgba(0, 0, 0, 0.5)', 'oklch(0.3 0.05 200)']) assert.equal(isTransparentColor(color), false, color)
})

test('the body background wins over the root, and the scheme comes from the root', () => {
  const ground = groundOf({ background: 'rgb(255, 255, 255)', color: 'rgb(0, 0, 0)', scheme: 'dark' }, { background: 'rgb(0, 54, 59)', color: 'rgb(230, 240, 240)' })
  assert.deepEqual(ground, { background: 'rgb(0, 54, 59)', color: 'rgb(230, 240, 240)', scheme: 'dark' })
})

test('a transparent body uses the root background; both transparent gives none', () => {
  assert.equal(groundOf({ background: 'rgb(10, 10, 10)', color: '', scheme: '' }, { background: 'rgba(0, 0, 0, 0)', color: 'red' }).background, 'rgb(10, 10, 10)')
  const none = groundOf({ background: 'rgba(0, 0, 0, 0)', color: 'black', scheme: '' }, null)
  assert.deepEqual(none, { background: '', color: 'black', scheme: 'normal' })
})
