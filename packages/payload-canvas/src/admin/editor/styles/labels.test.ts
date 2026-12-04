import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { StyleValue } from '../../../core'
import {
  alignAxes,
  alignmentHint,
  alignmentName,
  breakpointTooltip,
  fractionPercent,
  overrideHint,
  pixelText,
  sourceHint,
  spacingPixels,
  variantName,
} from './labels'

const widths = { base: 0, sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 }

const value = (over: Partial<StyleValue>): StyleValue => ({
  value: '4',
  negative: false,
  className: 'p-4',
  source: 'set',
  important: false,
  variant: { breakpoint: 'base', state: 'default' },
  ...over,
})

test('screen sizes read as device names, with the Tailwind prefix last', () => {
  assert.equal(variantName({ breakpoint: 'md', state: 'default' }), 'Tablet')
  assert.equal(variantName({ breakpoint: 'base', state: 'hover' }), 'All screens, on hover')
  assert.equal(breakpointTooltip('md', widths), 'Tablet: 768 px and up (md:)')
  assert.match(breakpointTooltip('base', widths), /^All screens/)
})

test('a label says where its value comes from', () => {
  assert.equal(sourceHint(null), undefined)
  assert.equal(sourceHint(value({})), 'Set for All screens: p-4')
  assert.equal(
    sourceHint(value({ source: 'inherited', className: 'md:p-4', variant: { breakpoint: 'md', state: 'default' } })),
    'Inherited from Tablet: md:p-4',
  )
  assert.match(sourceHint(value({ source: 'shorthand' })) ?? '', /^Inherited from p-4, which sets related values/)
  assert.equal(overrideHint(value({ className: 'lg:p-8', variant: { breakpoint: 'lg', state: 'default' } })), 'Changed from Laptop up: lg:p-8')
})

test('justify runs along the row and align across it; a column swaps them', () => {
  assert.deepEqual(alignAxes('', false), { justify: 'x', align: 'y', reversed: false })
  assert.deepEqual(alignAxes('flex-col', false), { justify: 'y', align: 'x', reversed: false })
  assert.deepEqual(alignAxes('flex-row-reverse', false), { justify: 'x', align: 'y', reversed: true })
  // A grid has no direction: justify is always X.
  assert.deepEqual(alignAxes('flex-col', true), { justify: 'x', align: 'y', reversed: false })
})

test('alignment options are named by side', () => {
  assert.equal(alignmentName('start', 'x'), 'Left')
  assert.equal(alignmentName('end', 'y'), 'Bottom')
  assert.equal(alignmentName('start', 'x', true), 'Right')
  assert.equal(alignmentName('end', 'y', true), 'Top')
  assert.equal(alignmentName('center', 'x'), 'Centre')
  assert.equal(alignmentName('evenly', 'x'), 'Space evenly')
  assert.equal(alignmentHint('stretch', 'y'), 'items fill the height')
  assert.equal(alignmentHint('start', 'x'), undefined)
})

test('scale steps show their size in pixels', () => {
  assert.equal(pixelText('3rem'), '48px')
  assert.equal(pixelText('0.875rem'), '14px')
  assert.equal(pixelText('20px'), '20px')
  assert.equal(pixelText('calc(var(--radius) - 4px)'), null)
  assert.equal(pixelText('-0.025em'), null)
  assert.equal(spacingPixels('4'), '16px')
  assert.equal(spacingPixels('0.5'), '2px')
  assert.equal(spacingPixels('px'), '1px')
  assert.equal(spacingPixels('full'), null)
  assert.equal(fractionPercent('1/2'), '50%')
  assert.equal(fractionPercent('2/3'), '66.67%')
  assert.equal(fractionPercent('auto'), null)
})
