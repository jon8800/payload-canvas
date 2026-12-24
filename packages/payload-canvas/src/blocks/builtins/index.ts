// The built-in blocks besides the basic ones. `defaultBlocks()` holds them; `builtinBlocks()` gives
// them alone. Client-safe, like the default blocks: plain data, no React. `defaultComponents` has
// their components; `builtinComponents()` makes them with the site's icons and labels. The live saved section block (`sectionRef`) is not one of them: the
// plugin adds it when saved sections are on.

import type { BlockDefinition } from '../../core/types'
import { markPackageBlocks } from '../../core/uniqueBlocks'
import { adjacentLinksBlock } from './adjacentLinks'
import { carouselBlock } from './carousel'
import { accordionBlock, disclosureBlock } from './disclosure'
import { embedBlock, type EmbedOptions } from './embed'
import { filterLinkBlock } from './filterLink'
import { iconBlock } from './icon'
import { marqueeBlock } from './marquee'
import { popupBlock } from './popup'
import { runwayBlock } from './runway'
import { tableOfContentsBlock } from './tableOfContents'
import { tabBlock, tabsBlock } from './tabs'

/** The built-ins you can include. `tabs` brings its child block type, `tab`. */
export const BUILTIN_TYPES = [
  'icon',
  'disclosure',
  'accordion',
  'popup',
  'tabs',
  'carousel',
  'marquee',
  'tableOfContents',
  'filterLink',
  'adjacentLinks',
  'embed',
  'stickyRunway',
] as const

export type BuiltinType = (typeof BUILTIN_TYPES)[number]

export type BuiltinBlocksOptions = {
  /**
   * The built-ins to add. Default: all of them, but `icon` only with `icons` or `mediaCollection`,
   * and `embed` only with `embed`.
   */
  include?: readonly BuiltinType[]
  /**
   * The names of the site's icons, for the `icon` block: the keys of the map the site gives
   * `builtinComponents({ icons })`. Plain strings, so the Payload config loads no React.
   */
  icons?: readonly string[]
  /** The upload collection for own icons (SVG files) in the `icon` block. `defaultBlocks()` passes its own. */
  mediaCollection?: string
  /**
   * Turns on the `embed` block (custom HTML) and sets who may change its code. `{}`: everyone who
   * may edit the document. Custom code runs on the site, so it is never on by default.
   */
  embed?: EmbedOptions
}

/**
 * The built-in blocks besides the basic ones. `defaultBlocks()` holds them already, so most sites
 * do not call this. Next to `defaultBlocks()`, the ones made here win.
 */
export function builtinBlocks(options: BuiltinBlocksOptions = {}): BlockDefinition[] {
  const icons = options.icons ?? []
  const byDefault = (type: BuiltinType) => (type !== 'icon' || icons.length > 0 || options.mediaCollection !== undefined) && (type !== 'embed' || options.embed !== undefined)
  const include = new Set<string>(options.include ?? BUILTIN_TYPES.filter(byDefault))
  for (const type of include) {
    if (!(BUILTIN_TYPES as readonly string[]).includes(type)) throw new Error(`builtinBlocks: there is no built-in block "${type}".`)
  }
  const make: Record<BuiltinType, () => BlockDefinition[]> = {
    icon: () => [iconBlock(icons, { mediaCollection: options.mediaCollection })],
    disclosure: () => [disclosureBlock()],
    accordion: () => [accordionBlock()],
    popup: () => [popupBlock()],
    tabs: () => [tabsBlock(), tabBlock()],
    carousel: () => [carouselBlock()],
    marquee: () => [marqueeBlock()],
    tableOfContents: () => [tableOfContentsBlock()],
    filterLink: () => [filterLinkBlock()],
    adjacentLinks: () => [adjacentLinksBlock()],
    embed: () => [embedBlock(options.embed)],
    stickyRunway: () => [runwayBlock()],
  }
  return markPackageBlocks(BUILTIN_TYPES.filter((type) => include.has(type)).flatMap((type) => make[type]()))
}

export { ADJACENT_LINKS_BLOCK, ADJACENT_LINKS_LABELS, adjacentLinksBlock } from './adjacentLinks'
export { CAROUSEL_BLOCK, CAROUSEL_CLASS_MAP, CAROUSEL_LABELS, carouselBlock } from './carousel'
export { ACCORDION_BLOCK, accordionBlock, DISCLOSURE_BLOCK, DISCLOSURE_CLASS_MAP, disclosureBlock } from './disclosure'
export { FILTER_LINK_BLOCK, filterHref, filterLinkBlock, type FilterLinkTarget, type FilterQuery } from './filterLink'
export { EMBED_BLOCK, EMBED_LABELS, EMBED_MAX_LENGTH, embedBlock, type EmbedOptions } from './embed'
export { faqItems, faqJsonLd, type FaqItem } from './faq'
export { ICON_BLOCK, iconBlock, type IconBlockOptions } from './icon'
export { MARQUEE_BLOCK, MARQUEE_CSS, MARQUEE_SECONDS, marqueeBlock } from './marquee'
export { POPUP_BLOCK, POPUP_CLASS_MAP, POPUP_LABELS, popupBlock } from './popup'
export { RUNWAY_BLOCK, RUNWAY_CSS, RUNWAY_LENGTHS, RUNWAY_TOP, runwayBlock } from './runway'
export { SECTION_REF_BLOCK, SECTION_REF_MISSING, SECTION_REF_SLOT, SECTION_REF_VALUES, sectionDetachOps, sectionRefBlock, sectionRefBlocks, sectionRefId } from './sectionRef'
export { TABLE_OF_CONTENTS_BLOCK, TABLE_OF_CONTENTS_LABELS, tableOfContentsBlock } from './tableOfContents'
export { TAB_BLOCK, tabBlock, TABS_BLOCK, TABS_CLASS_MAP, TABS_LABELS, tabsBlock } from './tabs'
