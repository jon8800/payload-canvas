// The selection path in the status bar, shortened for deep blocks. Pure.

/** Paths up to this length show every item. */
const FULL_PATH = 4

/**
 * Splits a path for the status bar. A long path keeps its first item and its last two; the items
 * between them go in `hidden`, which the bar shows as "…" with a menu. A short path is all `head`.
 */
export function collapsePath<T>(path: readonly T[]): { head: T[]; hidden: T[]; tail: T[] } {
  if (path.length <= FULL_PATH) return { head: [...path], hidden: [], tail: [] }
  return { head: path.slice(0, 1), hidden: path.slice(1, -2), tail: path.slice(-2) }
}
