// One control for the screen size, as in Webflow: each choice sizes the canvas and picks the
// screen size the Styles panel edits, so what you see is what you style. Styles are mobile-first
// (Tailwind), so "All screens" and "Phone" both edit the base styles: All screens fills the free
// space, Phone shows a phone-wide canvas. A custom width (typed or dragged) styles the screen size
// that starts at that width. Pure, so it has a unit test.

import type { Breakpoint, Variant } from '../../core'
import type { IconName } from './icons'
import { BREAKPOINT_NAMES, breakpointAt, breakpointRange, canvasWidthFor, MOBILE_WIDTH } from './styles/tokens'

export type ScreenChoiceId = 'all' | 'phone' | Exclude<Breakpoint, 'base'>

export type ScreenChoice = { id: ScreenChoiceId; breakpoint: Breakpoint; icon: IconName; name: string }

export const SCREEN_CHOICES: readonly ScreenChoice[] = [
  { id: 'all', breakpoint: 'base', icon: 'screensAll', name: BREAKPOINT_NAMES.base },
  { id: 'phone', breakpoint: 'base', icon: 'mobile', name: 'Phone' },
  { id: 'sm', breakpoint: 'sm', icon: 'phoneWide', name: BREAKPOINT_NAMES.sm },
  { id: 'md', breakpoint: 'md', icon: 'tablet', name: BREAKPOINT_NAMES.md },
  { id: 'lg', breakpoint: 'lg', icon: 'laptop', name: BREAKPOINT_NAMES.lg },
  { id: 'xl', breakpoint: 'xl', icon: 'desktop', name: BREAKPOINT_NAMES.xl },
  { id: '2xl', breakpoint: '2xl', icon: 'monitorWide', name: BREAKPOINT_NAMES['2xl'] },
]

type Widths = Record<Breakpoint, number>

/** The canvas width of a choice: null (fill the free space) for All screens, else the size's width. */
export function choiceWidth(choice: ScreenChoice, widths: Widths): number | null {
  if (choice.id === 'all') return null
  if (choice.id === 'phone') return MOBILE_WIDTH
  return canvasWidthFor(widths, choice.breakpoint)
}

/** The pressed choice: the styled screen size; for the base styles, All screens when the canvas fills the space. */
export function activeChoice(breakpoint: Breakpoint, canvasWidth: number | null): ScreenChoiceId {
  if (breakpoint !== 'base') return breakpoint
  return canvasWidth === null ? 'all' : 'phone'
}

/** The tooltip of a choice. All screens says which layout the canvas shows while it fills the space. */
export function choiceTooltip(choice: ScreenChoice, widths: Widths, frameWidth: number): string {
  if (choice.id === 'all') {
    const shown = frameWidth > 0 ? ` The canvas fills the free space and shows the ${BREAKPOINT_NAMES[breakpointAt(widths, frameWidth)]} layout.` : ''
    return `All screens: styles here apply at every size.${shown}`
  }
  if (choice.id === 'phone') return `Phone, ${MOBILE_WIDTH} px: shows and styles what every screen gets (the base styles).`
  return `${choice.name}, ${breakpointRange(widths, choice.breakpoint)}: styles here apply from ${widths[choice.breakpoint]} px up.`
}

type ScreenStore = {
  setVariant(variant: Variant): void
  setCanvasWidth(width: number | null): void
}

/** Picks a choice: sizes the canvas and switches the styled screen size (same state). */
export function chooseScreen(store: ScreenStore, variant: Variant, widths: Widths, id: ScreenChoiceId): void {
  const choice = SCREEN_CHOICES.find((c) => c.id === id)
  if (!choice) return
  store.setCanvasWidth(choiceWidth(choice, widths))
  store.setVariant({ ...variant, breakpoint: choice.breakpoint })
}

/** The choice that edits a screen size: All screens for the base styles. */
export function choiceForBreakpoint(breakpoint: Breakpoint): ScreenChoiceId {
  return breakpoint === 'base' ? 'all' : breakpoint
}

/** A custom canvas width: the styled screen size follows it (the size that starts at that width). */
export function resizeCanvas(store: ScreenStore, variant: Variant, widths: Widths, width: number): void {
  store.setCanvasWidth(width)
  store.setVariant({ ...variant, breakpoint: breakpointAt(widths, width) })
}
