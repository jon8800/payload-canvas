// The first time an editor opens a long page, Layers shows its sections only. With every block
// open, a page of 90 blocks starts as a long list of nested stacks, and the page's parts are hard
// to find. After that, Layers keeps what the user opens and closes.

import { walkBlocks } from '../../core/tree'
import type { Layout } from '../../core/types'
import { topSectionsCollapsed } from './outlineRows'

/** Shorter pages open with every layer open. */
export const LONG_PAGE_BLOCKS = 40

const SEEN_KEY = 'payload-builder:layers-seen'
const SEEN_MAX = 300

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

function seenBefore(key: string, storage: Storage): boolean {
  const stored: unknown = JSON.parse(storage.getItem(SEEN_KEY) ?? '[]')
  const seen = Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []
  if (seen.includes(key)) return true
  storage.setItem(SEEN_KEY, JSON.stringify([...seen, key].slice(-SEEN_MAX)))
  return false
}

/** The blocks to collapse when the document `key` opens with `layout`, or null to leave Layers as it is. */
export function firstOpenCollapsed(key: string, layout: Layout, storage: Storage): Set<string> | null {
  try {
    if (seenBefore(key, storage)) return null
  } catch {
    // Storage blocked: every visit would count as the first one, and close what the user opened.
    return null
  }
  let count = 0
  walkBlocks(layout, () => {
    count++
  })
  return count >= LONG_PAGE_BLOCKS ? topSectionsCollapsed(layout) : null
}
