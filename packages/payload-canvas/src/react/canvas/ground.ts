// The colors of the canvas page, read once the canvas shows the layout. The editor keeps them and
// draws its loading state in them the next time the canvas loads, so the canvas never flashes a
// color the site does not have (white on a dark site).

import type { CanvasGround } from '../../protocol'

/** True for a color that paints nothing: empty, `transparent`, or an alpha of 0. */
export function isTransparentColor(color: string): boolean {
  const value = color.trim().toLowerCase()
  if (!value || value === 'transparent') return true
  // rgba(0, 0, 0, 0), rgb(0 0 0 / 0), color(srgb 0 0 0 / 0)
  return /(?:,|\/)\s*0(?:\.0+)?%?\s*\)$/.test(value)
}

type Colors = { background: string; color: string }

/**
 * The page's colors from the computed styles of the root (`<html>`) and the body. The body's
 * background wins, as the browser paints it on the whole page; else the root's. The text color
 * is the body's. Empty background when both are transparent.
 */
export function groundOf(root: Colors & { scheme: string }, body: Colors | null): CanvasGround {
  const background = body && !isTransparentColor(body.background) ? body.background : isTransparentColor(root.background) ? '' : root.background
  return { background, color: body?.color || root.color, scheme: root.scheme || 'normal' }
}

/** The canvas page's colors, from the document's computed styles. */
export function readCanvasGround(doc: Document): CanvasGround {
  const view = doc.defaultView
  const rootStyle = view?.getComputedStyle(doc.documentElement)
  const bodyStyle = doc.body ? view?.getComputedStyle(doc.body) : null
  return groundOf(
    { background: rootStyle?.backgroundColor ?? '', color: rootStyle?.color ?? '', scheme: rootStyle?.colorScheme ?? '' },
    bodyStyle ? { background: bodyStyle.backgroundColor, color: bodyStyle.color } : null,
  )
}
