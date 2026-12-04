// The canvas frame's size and zoom, and the width a resize handle drag gives. Pure, so it is easy to test.
// The frame stays centered, so a handle moves both edges: the width changes by twice the pointer
// distance. The zoom stays the same during a drag.

import { DESKTOP_WIDTH, MAX_CANVAS_WIDTH, MIN_CANVAS_WIDTH } from '../styles/viewport'

/** "fit" zooms the frame out until it fits the stage. A number is a fixed zoom; the stage scrolls sideways. */
export type ZoomMode = 'fit' | number

export type FrameLayout = {
  /** Frame width in CSS px. 0 while a fluid canvas waits for the stage to be measured. */
  width: number
  /** The zoom that fits the frame into the stage: 1 when it fits already. */
  fit: number
  /** The zoom in use. */
  zoom: number
  /** Fluid on a stage at least as wide as the desktop: the frame fills it at 100 %, with no zoom. */
  fills: boolean
}

/**
 * True when a fluid canvas fills the stage at 100 %. A stage narrower than the desktop (a laptop
 * with both panels open) would show the phone or tablet layout without saying so, so fluid then
 * shows the desktop width, zoomed out to fit. Before the stage is measured (0) it fills.
 */
export function fillsStage(canvasWidth: number | null, stage: number): boolean {
  return canvasWidth === null && (stage <= 0 || stage >= DESKTOP_WIDTH)
}

/** The frame's width and zoom for the stored canvas width (`null`: fluid), the stage width and the zoom mode. */
export function frameLayout(canvasWidth: number | null, stage: number, mode: ZoomMode): FrameLayout {
  if (fillsStage(canvasWidth, stage)) return { width: Math.max(0, stage), fit: 1, zoom: 1, fills: true }
  const width = canvasWidth ?? DESKTOP_WIDTH
  const fit = stage > 0 && width > stage ? stage / width : 1
  return { width, fit, zoom: mode === 'fit' ? fit : mode, fills: false }
}

/** With the snap key held, a width this close (in CSS px) to a breakpoint or device width jumps to it. */
export const SNAP_DISTANCE = 32

export type ResizeStart = {
  /** Frame width in CSS px when the drag started. */
  width: number
  /** The frame zoom: screen px per CSS px. */
  zoom: number
  /** The handle: -1 on the left edge, 1 on the right edge. */
  side: -1 | 1
  /** Widest frame on screen, in screen px (the stage). */
  space: number
}

/** The frame width for a pointer `dx` screen px from where the drag started. Snaps to `snap` widths when given. */
export function resizedWidth(start: ResizeStart, dx: number, snap: readonly number[] = []): number {
  const max = Math.max(MIN_CANVAS_WIDTH, Math.min(MAX_CANVAS_WIDTH, Math.floor(start.space / (start.zoom || 1))))
  const raw = start.width + (2 * start.side * dx) / (start.zoom || 1)
  let width = Math.round(Math.min(max, Math.max(MIN_CANVAS_WIDTH, raw)))
  let best = SNAP_DISTANCE
  for (const candidate of snap) {
    const distance = Math.abs(candidate - width)
    if (candidate >= MIN_CANVAS_WIDTH && candidate <= max && distance <= best) {
      best = distance
      width = candidate
    }
  }
  return width
}
