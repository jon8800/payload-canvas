// Which inspector tab a selected block opens on. Pure: no DOM, no React.

import { AB_TEST_BLOCK, AB_VARIANT_BLOCK } from '../../abtests/shared'
import { SECTION_REF_BLOCK } from '../../blocks/builtins/sectionRef'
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
 * 4. the tab the user picked last for any block;
 * 5. before the first pick: Content for a block with content of its own (a heading, an image, a
 *    button), Styles for a container.
 */
export function preferredTab(def: BlockDefinition | undefined, type: string, picks: TabPicks, lastPick: BlockTab | null): BlockTab {
  const picked = picks[type]
  if (picked) return picked
  if (def?.defaultTab) return def.defaultTab
  if (contentFirst(def)) return 'content'
  if (lastPick) return lastPick
  return def && def.fields.length > 0 && !def.slots ? 'content' : 'styles'
}

/** True when the block or one of its parts takes classes, so the Styles tab has controls. */
export function hasStyles(def: BlockDefinition | undefined): boolean {
  return def?.styles !== false || blockParts(def).length > 0
}

/**
 * The tabs a block of this type shows. Only tabs that change something:
 * - Styles when the block or one of its parts takes classes (`hasStyles`);
 * - Motion and Advanced only when the layout stores them (`builderData`: not a Payload blocks field).
 *   A live saved section has no element of its own on the site, so animations have nothing to
 *   move: it gets Advanced (to hide it) without Motion.
 */
export function blockTabs(def: BlockDefinition | undefined, builderData: boolean): BlockTab[] {
  const tabs: BlockTab[] = ['content']
  // An A/B test and its versions have no element of their own: nothing to style, move or name.
  if (def?.type === AB_TEST_BLOCK || def?.type === AB_VARIANT_BLOCK) return tabs
  if (hasStyles(def)) tabs.push('styles')
  if (!builderData) return tabs
  if (def?.type !== SECTION_REF_BLOCK) tabs.push('motion')
  tabs.push('advanced')
  return tabs
}

/** The tab a block opens on: the preferred tab, unless the block does not show it (`tabs`, from `blockTabs`). */
export function tabFor(preferred: BlockTab, def: BlockDefinition | undefined, justAdded: boolean, tabs: readonly BlockTab[]): BlockTab {
  const hasFields = (def?.fields.length ?? 0) > 0
  // A block that was just added opens on its content, so typing starts at once.
  if (justAdded && hasFields) return 'content'
  if (preferred === 'content' && !hasFields && tabs.includes('styles')) return 'styles'
  return tabs.includes(preferred) ? preferred : 'content'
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
