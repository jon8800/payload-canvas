// The canvas page's colors, kept in the browser after each load (the canvas sends them with
// `painted`). The editor draws the frame and its loading state in them while the canvas loads, so
// a dark site never flashes white. Before the first load: the admin's own colors.

import type { CanvasGround } from '../../protocol'

const KEY_PREFIX = 'payload-canvas:ground:'

/** The storage key for one canvas page. */
export const groundKey = (canvasPath: string) => `${KEY_PREFIX}${canvasPath}`

/** The stored value as a ground, or null when it is missing or not one. */
export function parseGround(text: string | null): CanvasGround | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as Partial<CanvasGround> | null
    if (!value || typeof value !== 'object') return null
    const { background, color, scheme } = value
    if (typeof background !== 'string' || typeof color !== 'string' || typeof scheme !== 'string') return null
    return { background, color, scheme }
  } catch {
    return null
  }
}

/** The ground of the last load of this canvas page, or null. */
export function loadGround(canvasPath: string): CanvasGround | null {
  try {
    return parseGround(window.localStorage.getItem(groundKey(canvasPath)))
  } catch {
    return null
  }
}

/** Keeps the ground for the next load. Storage may be full or off: then nothing is kept. */
export function saveGround(canvasPath: string, ground: CanvasGround): void {
  try {
    window.localStorage.setItem(groundKey(canvasPath), JSON.stringify(ground))
  } catch {
    // Nothing to do: the next load uses the admin's colors.
  }
}

/** A value safe in a CSS custom property: a color string without `;`, braces or quotes. */
const safeColor = (value: string) => (value && !/[;{}"'\\<>]/.test(value) ? value : null)

/**
 * The frame's custom properties for a ground: `--be-canvas-ground` (background) and
 * `--be-canvas-ink` (text). Missing or unsafe values are left out, so the admin's colors apply.
 */
export function groundVariables(ground: CanvasGround | null): Record<string, string> {
  const out: Record<string, string> = {}
  const background = safeColor(ground?.background ?? '')
  const ink = safeColor(ground?.color ?? '')
  if (background) out['--be-canvas-ground'] = background
  if (ink) out['--be-canvas-ink'] = ink
  return out
}

/** Whether the canvas shows the layout. `load`: the page load the editor last heard from (see the `ready` message). */
export type CanvasLoad = { load: number | null; shown: boolean }

export const CANVAS_LOADING: CanvasLoad = { load: null, shown: false }

/**
 * The next state after a message from the canvas. A `ready` of a new page load starts the
 * loading state again; `painted` and `error` end it (an error must be visible). Returns the same
 * object when nothing changes.
 */
export function canvasLoadStep(state: CanvasLoad, message: { type: string; load?: number }): CanvasLoad {
  if (message.type === 'ready') {
    // A canvas from before `load` existed sends none: it never starts the loading state again.
    if (message.load === undefined || message.load === state.load) return state
    return { load: message.load, shown: false }
  }
  if ((message.type === 'painted' || message.type === 'error') && !state.shown) return { ...state, shown: true }
  return state
}

/** The `color-scheme` to put on the iframe: the canvas page's own, so the browser paints no backdrop of its own. */
export function groundScheme(ground: CanvasGround | null): string | undefined {
  const scheme = ground?.scheme.trim()
  return scheme && /^[a-z\s-]+$/i.test(scheme) ? scheme : undefined
}
