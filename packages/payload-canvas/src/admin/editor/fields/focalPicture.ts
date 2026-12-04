// The picture the focal point picker draws. A click maps to a point on this picture, so it must
// have the same shape as the original: a cropped copy would move the point.

type Size = { url?: unknown; width?: unknown; height?: unknown }

/** The smallest copy this wide or wider is used, when one has the original's shape. */
const MIN_WIDTH = 320

const shapeOf = (width: unknown, height: unknown): number | null =>
  typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? width / height : null

/** The smallest copy of at least 320 px wide with the picture's shape, else the original. */
export function focalPictureUrl(doc: Record<string, unknown> | null): string | null {
  if (!doc) return null
  const original = typeof doc.url === 'string' ? doc.url : null
  const shape = shapeOf(doc.width, doc.height)
  if (shape === null) return original
  const sizes = Object.values((doc.sizes as Record<string, Size> | undefined) ?? {})
  let best: { url: string; width: number } | null = null
  for (const size of sizes) {
    const own = shapeOf(size.width, size.height)
    if (typeof size.url !== 'string' || own === null || Math.abs(own / shape - 1) >= 0.01) continue
    const width = size.width as number
    if (width < MIN_WIDTH || (best && best.width <= width)) continue
    best = { url: size.url, width }
  }
  return best?.url ?? original
}
