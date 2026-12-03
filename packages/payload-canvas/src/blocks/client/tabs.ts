// Read by the tabs component in the browser. A leaf module: no block definitions, so the
// component's JavaScript does not carry them. The block definition re-exports these values.
import { classMap } from './helpers'

/** The child block type of the tabs block: one tab with its label and content. */
export const TAB_BLOCK = 'tab'

/** Classes the tabs component adds itself. Sizes and colours come from the parts' classes. */
export const TABS_CLASS_MAP = classMap({
  tab: 'cursor-pointer',
})

/**
 * The tabs' labels and their English defaults. `{n}`: the tab number, for a tab without a label.
 * `pauseLabel` and `playLabel`: the autoplay button.
 */
export const TABS_LABELS = { tabLabel: 'Tab {n}', pauseLabel: 'Pause', playLabel: 'Play' }

/**
 * The widths below which a tabs block can show as a list (the `stackBelow` prop): Tailwind's
 * default breakpoints. Below the width, every tab shows its panel under it.
 */
export const TABS_STACK_WIDTHS = { sm: '40rem', md: '48rem', lg: '64rem', xl: '80rem' } as const

export type TabsStackBelow = keyof typeof TABS_STACK_WIDTHS

/** The `stackBelow` value, or null when the tabs never show as a list. */
export function stackBelowOf(value: unknown): TabsStackBelow | null {
  return typeof value === 'string' && value in TABS_STACK_WIDTHS ? (value as TabsStackBelow) : null
}

/** Autoplay: the seconds each tab stays open, from the `seconds` prop (1 to 60, default 5). */
export function autoplaySeconds(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(60, Math.max(1, value)) : 5
}

/** The keyframes of the autoplay progress line. */
export const TABS_PROGRESS_ANIMATION = 'builder-tabs-progress'

const stackRules = (name: TabsStackBelow, width: string): string => {
  const at = `[data-tabs-stack=${name}]`
  return [
    // Below the width: one column. The tab row and the panel box step aside (display: contents), so
    // the tabs and the panels sit in one column, in the order their inline `order` gives.
    `@media (width < ${width}){`,
    `[data-tabs]${at}{display:flex;flex-direction:column}`,
    `${at}>[data-tabs-list],${at}>[data-tabs-panels]{display:contents}`,
    `${at}>[data-tabs-panels]>[data-tabs-pause],${at}>[data-tabs-list]>*>[data-tabs-progress]{display:none}`,
    '}',
    // From the width up: the closed panels hide. (The server cannot know the width, so it marks them
    // with an attribute instead of `hidden`.)
    `@media (width >= ${width}){${at}>[data-tabs-panels]>[data-tab-hidden]{display:none}}`,
  ].join('')
}

/**
 * The tabs' own CSS, on pages with a tabs block that autoplays or shows as a list on small
 * screens: the progress line's keyframes and the list layout for each width.
 */
export const TABS_CSS = [
  `@keyframes ${TABS_PROGRESS_ANIMATION}{from{transform:scaleX(0)}to{transform:scaleX(1)}}`,
  ...Object.entries(TABS_STACK_WIDTHS).map(([name, width]) => stackRules(name as TabsStackBelow, width)),
].join('\n')
