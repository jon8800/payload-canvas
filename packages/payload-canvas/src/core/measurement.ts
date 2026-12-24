// Moving a canvas measurement by a page scroll. Pure: no DOM, no React.

import type { CanvasMeasurement, Rect } from './types'

/**
 * The measurement after the page scrolled to `scroll`. Right only when every measured element
 * scrolls with the page: the canvas sends `scrolled` instead of a new measurement only then.
 */
export function scrollMeasurement(base: CanvasMeasurement, scroll: CanvasMeasurement['scroll']): CanvasMeasurement {
  const dx = scroll.x - base.scroll.x
  const dy = scroll.y - base.scroll.y
  if (dx === 0 && dy === 0) return base
  const move = (r: Rect): Rect => ({ x: r.x - dx, y: r.y - dy, width: r.width, height: r.height })
  const moved = <T extends { rect: Rect }>(item: T): T => ({ ...item, rect: move(item.rect) })
  return {
    ...base,
    scroll,
    blocks: base.blocks.map(moved),
    slots: base.slots.map(moved),
    ...(base.root ? { root: move(base.root) } : {}),
    ...(base.regions ? { regions: base.regions.map(moved) } : {}),
    ...(base.parts ? { parts: base.parts.map(moved) } : {}),
    ...(base.layers ? { layers: base.layers.map(moved) } : {}),
  }
}
