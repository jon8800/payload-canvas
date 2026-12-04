// "Hide on phones / tablets / desktops" in the Advanced tab. The boxes write the same classes as
// the Styles panel does when you pick a screen size and set Display to None: mobile-first display
// classes (`hidden md:flex`). Pure: no DOM, no React.

import { getStyleValue, setStyleValue, type Breakpoint, type StyleTokenHints } from '../../core'

export type ScreenRange = 'phone' | 'tablet' | 'desktop'

/** Each screen range and the breakpoints inside it: phones below md, tablets at md, desktops from lg. */
export const SCREEN_RANGES: readonly { id: ScreenRange; breakpoints: readonly Breakpoint[] }[] = [
  { id: 'phone', breakpoints: ['base', 'sm'] },
  { id: 'tablet', breakpoints: ['md'] },
  { id: 'desktop', breakpoints: ['lg', 'xl', '2xl'] },
]

const ORDER: readonly Breakpoint[] = SCREEN_RANGES.flatMap((range) => range.breakpoints)

/** Display values the Styles panel offers (core/styles/properties.ts), other than `hidden`. */
const DISPLAY_VALUES = new Set(['block', 'inline-block', 'inline', 'flex', 'inline-flex', 'grid', 'inline-grid', 'contents'])

const at = (breakpoint: Breakpoint) => ({ breakpoint, state: 'default' as const })

function safeDisplay(className: string, breakpoint: Breakpoint, tokens: StyleTokenHints): string | null {
  try {
    return getStyleValue(className, 'display', at(breakpoint), tokens)?.value ?? null
  } catch {
    return null
  }
}

/** True for each range where the block's classes hide it at every breakpoint of the range. */
export function hiddenRanges(className: string | null | undefined, tokens: StyleTokenHints = {}): Record<ScreenRange, boolean> {
  const classes = className ?? ''
  const out = { phone: false, tablet: false, desktop: false }
  for (const range of SCREEN_RANGES) out[range.id] = range.breakpoints.every((bp) => safeDisplay(classes, bp, tokens) === 'hidden')
  return out
}

/** The display a breakpoint's own class sets (default state), or null. */
function ownDisplay(className: string, breakpoint: Breakpoint, tokens: StyleTokenHints): string | null {
  const value = getStyleValue(className, 'display', at(breakpoint), tokens)
  return value && value.variant.breakpoint === breakpoint ? value.value : null
}

/**
 * A computed CSS display (from the canvas) as a Styles panel value. `none` and unknown values give
 * `block`, the display most elements have.
 */
export function displayValue(computed: string | null | undefined): string {
  const value = (computed ?? '').trim()
  return DISPLAY_VALUES.has(value) ? value : 'block'
}

/**
 * The classes with the block hidden (or shown) on one screen range, other breakpoints unchanged.
 * Showing a range again uses the display the block has around it: the nearest display class at or
 * below that breakpoint, else the nearest above. `shownDisplay` is used when the block has no
 * display class at all and must be shown again after a hidden breakpoint (its own CSS display).
 */
export function setHiddenOn(
  className: string | null | undefined,
  range: ScreenRange,
  hide: boolean,
  { tokens = {}, shownDisplay = 'block' }: { tokens?: StyleTokenHints; shownDisplay?: string } = {},
): string {
  let classes = className ?? ''
  const own = new Map(ORDER.map((bp) => [bp, ownDisplay(classes, bp, tokens)]))
  const ranged = new Set(SCREEN_RANGES.find((r) => r.id === range)?.breakpoints ?? [])
  const hidden = new Map(ORDER.map((bp) => [bp, ranged.has(bp) ? hide : safeDisplay(classes, bp, tokens) === 'hidden']))
  const shownValue = (bp: Breakpoint): string | null => {
    const index = ORDER.indexOf(bp)
    const below = ORDER.slice(0, index + 1).toReversed()
    const above = ORDER.slice(index + 1)
    for (const candidate of [...below, ...above]) {
      const value = own.get(candidate)
      if (value && value !== 'hidden') return value
    }
    return null
  }
  // Walk up the breakpoints: a class only where the value in effect changes.
  let current: string | null = null
  for (const bp of ORDER) {
    let want = hidden.get(bp) ? 'hidden' : shownValue(bp)
    let target: string | null
    if (want === null) {
      // No display class anywhere: after a hidden breakpoint the block needs one to show again.
      want = current === 'hidden' ? displayValue(shownDisplay) : current
      target = current === 'hidden' ? want : null
    } else {
      target = want === current ? null : want
    }
    current = want
    classes = setStyleValue(classes, 'display', at(bp), target, { tokens })
  }
  return classes.trim().replace(/\s+/g, ' ')
}
