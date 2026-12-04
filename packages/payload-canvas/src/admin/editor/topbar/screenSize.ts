// The screen size the canvas shows, in the Styles panel's words ("Tablet", not "md"). Pure, so it has a unit test.

import type { Breakpoint } from '../../../core'
import { BREAKPOINT_NAMES, breakpointAt, breakpointRange } from '../styles/tokens'
import { DESKTOP_WIDTH } from '../styles/viewport'

export type ScreenSize = {
  breakpoint: Breakpoint
  /** "Tablet" */
  name: string
  /** A sentence for the tooltip and screen readers. */
  hint: string
}

/** The screen size at a canvas width in px. Null while the width is unknown (0). */
export function screenSizeAt(widths: Record<Breakpoint, number>, px: number): ScreenSize | null {
  if (!(px > 0)) return null
  const breakpoint = breakpointAt(widths, px)
  const name = BREAKPOINT_NAMES[breakpoint]
  const hint =
    breakpoint === 'base'
      ? `The canvas shows the styles for ${name.toLowerCase()}: no larger screen size starts at ${px} px.`
      : `The canvas shows the ${name} styles (${breakpointRange(widths, breakpoint)}).`
  return { breakpoint, name, hint }
}

/** The tooltip of the "fill the free space" device button. */
export const FILL_HINT = `Fill the free space\nNarrower than ${DESKTOP_WIDTH} px: shows ${BREAKPOINT_NAMES.xl}, shrunk to fit`
