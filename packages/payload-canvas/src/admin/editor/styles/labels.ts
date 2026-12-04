// The words the Styles panel shows: screen sizes, where a value comes from, plain names and hints
// for the controls, and pixel sizes for scale steps. Words only: nothing here changes which
// classes the panel writes. Pure.

import type { Breakpoint, StyleState, StyleValue, Variant } from '../../../core'
import { BREAKPOINT_NAMES, breakpointRange, toPx } from './tokens'

export const STATE_LABELS: Record<StyleState, string> = {
  default: 'Default',
  hover: 'On hover',
  focus: 'On focus',
  active: 'While pressed',
}

/** "Tablet", or "Tablet, on hover". */
export function variantName(variant: Variant): string {
  const name = BREAKPOINT_NAMES[variant.breakpoint]
  return variant.state === 'default' ? name : `${name}, ${STATE_LABELS[variant.state].toLowerCase()}`
}

/** Tooltip of a screen size button. The Tailwind prefix comes last, as a hint for developers. */
export function breakpointTooltip(bp: Breakpoint, widths: Record<Breakpoint, number>): string {
  if (bp === 'base') return 'All screens: every size, unless a wider size changes it'
  return `${BREAKPOINT_NAMES[bp]}: ${breakpointRange(widths, bp)} (${bp}:)`
}

/** Tooltip of a property label: where its value comes from, with the class for developers. */
export function sourceHint(value: StyleValue | null): string | undefined {
  if (!value) return undefined
  if (value.source === 'set') return `Set for ${variantName(value.variant)}: ${value.className}`
  if (value.source === 'shorthand') return `Inherited from ${value.className}, which sets related values together`
  return `Inherited from ${variantName(value.variant)}: ${value.className}`
}

/** A wider screen size sets its own value, so the canvas shows that one: "Changed from Tablet up: md:text-6xl". */
export function overrideHint(override: StyleValue): string {
  return `Changed from ${BREAKPOINT_NAMES[override.variant.breakpoint]} up: ${override.className}`
}

// ---------------------------------------------------------------------------
// Alignment: named by the side items go to, not by CSS's start and end
// ---------------------------------------------------------------------------

export type Axis = 'x' | 'y'

export const AXIS_LABELS: Record<Axis, string> = { x: 'Align X', y: 'Align Y' }

/**
 * Which way `justify-content` and `align-items` act. In a row (and in a grid) justify is X and
 * align is Y; in a column they swap. `reversed`: the row or column runs backwards, so justify's
 * start is on the other side.
 */
export function alignAxes(direction: string, grid: boolean): { justify: Axis; align: Axis; reversed: boolean } {
  const column = !grid && /col/.test(direction)
  return { justify: column ? 'y' : 'x', align: column ? 'x' : 'y', reversed: !grid && /reverse/.test(direction) }
}

const EDGES: Record<Axis, [start: string, end: string]> = { x: ['Left', 'Right'], y: ['Top', 'Bottom'] }

const SPREAD: Record<string, string> = {
  between: 'Space between',
  around: 'Space around',
  evenly: 'Space evenly',
  stretch: 'Stretch',
  baseline: 'Baseline',
}

/** "start" on X: "Left" ("Right" when reversed). "center": "Centre". "between": "Space between". */
export function alignmentName(match: string, axis: Axis, reversed = false): string {
  const [start, end] = EDGES[axis]
  if (match === 'start') return reversed ? end : start
  if (match === 'end') return reversed ? start : end
  if (match === 'center') return 'Centre'
  return SPREAD[match] ?? match
}

/** What the options that are not a side do, for their tooltips. */
export function alignmentHint(match: string, axis: Axis): string | undefined {
  switch (match) {
    case 'between':
      return 'first and last item at the edges, equal space between'
    case 'around':
      return 'equal space on both sides of each item'
    case 'evenly':
      return 'equal space between the items and at the edges'
    case 'stretch':
      return axis === 'x' ? 'items fill the width' : 'items fill the height'
    case 'baseline':
      return 'the first lines of text line up'
    default:
      return undefined
  }
}

// ---------------------------------------------------------------------------
// Hints on the property labels: what the control does, then the CSS name for developers
// ---------------------------------------------------------------------------

export const PROP_HINTS: Record<string, string> = {
  display: 'How the content inside is laid out (display)',
  'flex-direction': 'Which way the items run (flex-direction)',
  'flex-wrap': 'What happens when the items do not fit on one line (flex-wrap)',
  'align-content': 'Where the wrapped lines sit (align-content)',
  'grid-cols': 'How many columns (grid-template-columns)',
  'grid-rows': 'How many rows (grid-template-rows)',
  'align-self': 'Overrides the parent’s alignment for this block (align-self)',
  flex: 'How the block grows or shrinks to fill the space (flex)',
  grow: 'Takes up free space when there is room (flex-grow)',
  shrink: 'Gets smaller when there is not enough room (flex-shrink)',
  basis: 'The size before it grows or shrinks (flex-basis)',
  order: 'Moves the block earlier or later without changing the layers (order)',
  'col-span': 'How many columns the block covers (grid-column)',
  'row-span': 'How many rows the block covers (grid-row)',
  overflow: 'What happens to content that does not fit (overflow)',
  'overflow-x': 'Content that does not fit the width (overflow-x)',
  'overflow-y': 'Content that does not fit the height (overflow-y)',
  'aspect-ratio': 'Width to height, such as 16/9 (aspect-ratio)',
  'object-fit': 'How an image or video fills its box (object-fit)',
  'object-position': 'Which part of the image stays in view (object-position)',
  position: 'Where the block sits: in the flow, or pinned to its parent or the window (position)',
  'z-index': 'Which block shows on top when blocks overlap (z-index)',
  'font-family': 'The typeface (font-family)',
  'font-size': 'Text size (font-size)',
  'font-weight': 'How bold the text is (font-weight)',
  'line-height': 'Space between lines of text (line-height)',
  'letter-spacing': 'Space between letters (letter-spacing)',
  'text-color': 'Text colour (color)',
  'text-align': 'Text alignment (text-align)',
  'font-style': 'Normal or italic (font-style)',
  'text-transform': 'Upper or lower case letters (text-transform)',
  'text-decoration': 'Underline and strike-through (text-decoration)',
  'white-space': 'How spaces and line breaks in the text behave (white-space)',
  'text-wrap': 'How lines break. Balance evens out the line lengths (text-wrap)',
  'background-color': 'Background colour (background-color)',
  'gradient-direction': 'A colour gradient and its direction (background-image)',
  'gradient-from': 'The gradient’s first colour (from)',
  'gradient-via': 'An optional middle colour (via)',
  'gradient-to': 'The gradient’s last colour (to)',
  radius: 'How round the corners are (border-radius)',
  'border-width': 'Border thickness (border-width)',
  'border-style': 'Solid, dashed or dotted line (border-style)',
  'border-color': 'Border colour (border-color)',
  opacity: 'How see-through the block is (opacity)',
  shadow: 'A drop shadow (box-shadow)',
  'backdrop-blur': 'Blurs what shows through behind the block (backdrop-filter)',
  cursor: 'The mouse pointer over the block (cursor)',
}

/** Hints for the labels of the compact field rows (Gap, Size, Max, …). */
export const ROW_HINTS: Record<string, string> = {
  gap: 'Space between the items (gap). X: between columns, Y: between rows',
  between: 'Space between the child blocks (space-x, space-y)',
  size: 'Width and height (width, height)',
  max: 'The block never grows past this (max-width, max-height)',
  min: 'The block never shrinks below this (min-width, min-height)',
  inset: 'Distance from every edge of the parent (inset)',
  sides: 'Distance from each edge of the parent (top, right, bottom, left)',
  corners: 'Each corner’s rounding: top left, top right, bottom right, bottom left',
  margin: 'Space outside the block (margin)',
  padding: 'Space inside the block, around its content (padding)',
}

// ---------------------------------------------------------------------------
// Pixel sizes for scale steps
// ---------------------------------------------------------------------------

/** "3rem" -> "48px", "0.875rem" -> "14px", "16px" -> "16px". Null for anything else (calc, em, %). */
export function pixelText(value: string): string | null {
  if (!/^-?[\d.]+(px|rem)$/.test(value.trim())) return null
  const px = toPx(value)
  if (px === null || !Number.isFinite(px)) return null
  return `${Number(px.toFixed(2))}px`
}

/** A spacing scale key in pixels: "4" -> "16px", "0.5" -> "2px", "px" -> "1px". Null for other values. */
export function spacingPixels(key: string): string | null {
  if (key === 'px') return '1px'
  if (!/^\d+(\.\d+)?$/.test(key)) return null
  return `${Number((Number(key) * 4).toFixed(2))}px`
}

/** Plain words for the size keywords in the width and height suggestions. */
export const SIZE_HINTS: Record<string, string> = {
  auto: 'Automatic',
  full: '100% of the parent',
  screen: '100% of the window',
  svh: 'Window height, browser bars shown',
  dvh: 'Window height, follows the browser bars',
  fit: 'Fits the content',
  min: 'As narrow as the content allows',
  max: 'The content on one line',
  px: '1px',
}

/** "1/2" -> "50%", "2/3" -> "66.67%". Null when it is not a fraction. */
export function fractionPercent(value: string): string | null {
  const match = /^(\d+)\/(\d+)$/.exec(value)
  if (!match || Number(match[2]) === 0) return null
  return `${Number(((Number(match[1]) / Number(match[2])) * 100).toFixed(2))}%`
}
