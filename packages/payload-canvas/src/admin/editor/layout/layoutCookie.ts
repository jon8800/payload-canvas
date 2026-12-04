// The editor's layout (panel sizes, hidden panels) in a cookie, so the server renders the first
// paint with it. Without it the server renders the default sizes, and the panels jump to the
// stored ones after hydration. Local storage stays the editor's own store (panels.ts,
// collapse.ts); the editor writes this cookie from it (Editor.tsx). Pure, except
// `writeLayoutCookie`. No client modules: the server view imports it.

import { clamp, PANELS, type PanelId, type PanelSizes } from './panels'

export const LAYOUT_COOKIE = 'payload-builder-layout'

export type EditorLayout = { sizes: PanelSizes; hidden: Readonly<Record<PanelId, boolean>> }

export const DEFAULT_LAYOUT: EditorLayout = { sizes: {}, hidden: { left: false, right: false } }

const ONE_YEAR = 60 * 60 * 24 * 365

/** The cookie's value as the editor wrote it. Anything else: the default layout. */
export function parseLayoutCookie(raw: string | null | undefined): EditorLayout {
  if (!raw) return DEFAULT_LAYOUT
  try {
    const value: unknown = JSON.parse(decodeURIComponent(raw))
    if (!value || typeof value !== 'object') return DEFAULT_LAYOUT
    const record = value as Record<string, unknown>
    const sizes: PanelSizes = {}
    for (const id of Object.keys(PANELS) as PanelId[]) {
      const px = record[id]
      if (typeof px === 'number' && Number.isFinite(px)) sizes[id] = Math.round(clamp(px, PANELS[id].min, PANELS[id].max))
    }
    return { sizes, hidden: { left: record.hideLeft === true, right: record.hideRight === true } }
  } catch {
    return DEFAULT_LAYOUT
  }
}

/** The cookie value: `{"left":320,"hideRight":true}`, URI-encoded. */
export function layoutCookieValue(layout: EditorLayout): string {
  return encodeURIComponent(
    JSON.stringify({
      ...layout.sizes,
      ...(layout.hidden.left ? { hideLeft: true } : {}),
      ...(layout.hidden.right ? { hideRight: true } : {}),
    }),
  )
}

/** The panel sizes as the CSS variables the stylesheet reads, for the editor root's `style`. */
export function layoutStyle(layout: EditorLayout): Record<string, string> {
  const style: Record<string, string> = {}
  for (const id of Object.keys(PANELS) as PanelId[]) {
    const px = layout.sizes[id]
    if (px !== undefined) style[PANELS[id].variable] = `${px}px`
  }
  return style
}

/** Writes the cookie for every admin page. */
export function writeLayoutCookie(layout: EditorLayout) {
  try {
    document.cookie = `${LAYOUT_COOKIE}=${layoutCookieValue(layout)}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  } catch {
    // Cookies blocked: the panels take their stored sizes after the first paint.
  }
}
