// Which inspector tab a selected block opens on. Pure: no DOM, no React.

import { blockParts } from '../../core/classes'
import type { BlockDefinition } from '../../core/types'

export type BlockTab = 'content' | 'styles' | 'motion' | 'advanced'

export const BLOCK_TABS: readonly BlockTab[] = ['content', 'styles', 'motion', 'advanced']

/** Tabs the user picked by hand, by block type. */
export type TabPicks = Readonly<Record<string, BlockTab>>

/**
 * True when the block's look does not come from classes: it has content fields, and neither the
 * block nor any of its parts starts with default classes. Such a block opens on Content.
 */
export function contentFirst(def: BlockDefinition | undefined): boolean {
  if (!def || def.fields.length === 0 || def.defaultClassName) return false
  return !blockParts(def).some((part) => part.defaultClassName)
}

/**
 * The tab a block of this type prefers, before the checks of `tabFor`:
 * 1. the tab the user picked by hand for this block type;
 * 2. the definition's `defaultTab`;
 * 3. Content for a block whose look is not class-driven (`contentFirst`);
 * 4. the tab the user picked last for any block (Styles at first, as in Webflow).
 */
export function preferredTab(def: BlockDefinition | undefined, type: string, picks: TabPicks, lastPick: BlockTab): BlockTab {
  const picked = picks[type]
  if (picked) return picked
  if (def?.defaultTab) return def.defaultTab
  if (contentFirst(def)) return 'content'
  return lastPick
}

/**
 * The tab a block opens on: the preferred tab, unless the block has nothing to show there.
 * `allTabs` is false when the layout stores only content and classes (no Motion or Advanced).
 */
export function tabFor(preferred: BlockTab, def: BlockDefinition | undefined, justAdded: boolean, allTabs: boolean): BlockTab {
  const hasFields = (def?.fields.length ?? 0) > 0
  if (!allTabs && preferred !== 'content' && preferred !== 'styles') return 'content'
  // A block that was just added opens on its content, so typing starts at once.
  if (justAdded && hasFields) return 'content'
  if (preferred !== 'content' && def?.styles === false) return 'content'
  if (preferred === 'content' && !hasFields && def?.styles !== false) return 'styles'
  return preferred
}

/** Reads a stored value of tab picks. Anything else gives no picks. */
export function parseTabPicks(value: string | null): Record<string, BlockTab> {
  if (!value) return {}
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, BlockTab] => BLOCK_TABS.includes(entry[1] as BlockTab)))
  } catch {
    return {}
  }
}
