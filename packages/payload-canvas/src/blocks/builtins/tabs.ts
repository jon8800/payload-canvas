import { defineBlock } from '../../core/blocks'
import type { BlockDefinition } from '../../core/types'
import { TAB_BLOCK, TABS_CLASS_MAP, TABS_LABELS, TABS_STACK_WIDTHS } from '../client/tabs'
import { classesOf, INTERACTIVE, labelsField, labelsHelp } from './shared'

export { TAB_BLOCK, TABS_CLASS_MAP, TABS_LABELS }

export const TABS_BLOCK = 'tabs'

/** The tabs' inner elements that take classes, with the classes new tabs start with. */
const TABS_PARTS = {
  list: { label: 'Tab row', defaultClassName: 'flex gap-1 border-b' },
  tab: { label: 'Each tab', defaultClassName: 'relative -mb-px border-b-2 border-transparent px-4 py-2 opacity-70 aria-selected:border-current aria-selected:opacity-100' },
  // The box around the panels (and the pause button). It fills the rest of the row beside a column of tabs.
  panels: { label: 'Panel box', defaultClassName: 'min-w-0 flex-auto' },
  // The panel that becomes visible fades in (150 ms; not with reduced motion).
  panel: { label: 'Each panel', defaultClassName: 'pt-6 transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none' },
  // Autoplay only. The open tab's line grows from 0 to its full width while the tab is open.
  progress: { label: 'Progress line', defaultClassName: 'absolute inset-x-0 bottom-0 h-0.5 bg-current' },
  // The pause button, or the box around the site's own pause button (`builtinComponents({ tabsPause })`).
  pause: { label: 'Pause button', defaultClassName: 'mt-4 cursor-pointer text-sm underline underline-offset-4' },
}

const TABS_CLASS = 'flex flex-col'

const STACK_OPTIONS = [
  { label: 'Never', value: 'never' },
  ...Object.entries(TABS_STACK_WIDTHS).map(([name, width]) => ({ label: `Below ${width} (${name})`, value: name })),
]

export function tabsBlock(): BlockDefinition {
  return defineBlock({
    type: TABS_BLOCK,
    label: 'Tabs',
    description: 'Content in tabs: one row of tab names, one panel shows at a time.',
    icon: 'tabs',
    category: 'Interactive',
    fields: [
      { name: 'label', type: 'text', label: 'Name for screen readers', localized: true },
      { name: 'vertical', type: 'checkbox', label: 'Tabs in a column', defaultValue: false },
      {
        name: 'autoplay',
        type: 'checkbox',
        label: 'Move to the next tab by itself',
        defaultValue: false,
        admin: {
          description:
            'Only while the tabs are on screen. It shows a pause button and a progress line on the open tab, and a mouse that rests on a tab ' +
            'opens it. It holds while the pointer or the keyboard focus is in the block, stops when the visitor picks a tab or ' +
            'presses pause, and does not start when the visitor asks for less motion. The editor never autoplays.',
        },
      },
      {
        name: 'seconds',
        type: 'number',
        label: 'Seconds on each tab',
        defaultValue: 5,
        min: 1,
        max: 60,
        admin: { custom: { builderCondition: { field: 'autoplay', truthy: true } } },
      },
      {
        name: 'stackBelow',
        type: 'select',
        label: 'Show as a list on small screens',
        defaultValue: 'never',
        options: STACK_OPTIONS,
        admin: {
          description: 'Below this width there are no tabs: each tab shows with its panel under it, all open, and nothing autoplays.',
        },
      },
      labelsField(TABS_LABELS, { tabLabel: 'Tab without a name', pauseLabel: 'Pause button', playLabel: 'Play button' }),
    ],
    // `min: 2`: tabs need at least two tabs, and a new tabs block starts with two (`starterSlots`).
    slots: { tabs: { label: 'Tabs', allow: [TAB_BLOCK], min: 2 } },
    parts: TABS_PARTS,
    defaultClassName: TABS_CLASS,
    classes: classesOf(TABS_CLASS_MAP),
    ai: {
      description:
        'Tabs: a row of tab buttons, and one panel visible at a time. Its "tabs" slot holds only "tab" blocks (at least ' +
        'two); each tab has a "label" prop (the button text), an optional "item" slot (blocks shown in the tab button in place ' +
        'of the label, for example a heading and a line of text) and a "content" slot (its panel). The first tab is open at ' +
        'first. It follows the WAI-ARIA tabs pattern: arrow keys move between tabs, Home and End jump to the first and ' +
        'last. Hidden panels stay in the HTML. "vertical": the tabs stand in a column (arrow up and down); lay the block ' +
        'out with its className ("flex flex-row gap-8") and the "list" part ("flex flex-col"). "autoplay": true moves to the ' +
        'next tab every "seconds" (default 5) while the block is on screen; it shows a pause button (part "pause", after the ' +
        'panels) and a line on the open tab that grows over the time (part "progress", inside each tab button; give the "tab" ' +
        'part "relative"). A mouse that rests on a tab for 150 ms opens it; autoplay holds while the pointer or the focus is inside, stops for good ' +
        'when the visitor picks a tab or presses pause, and never starts with reduced motion. "stackBelow" ("sm", "md", ' +
        '"lg" or "xl"): below that breakpoint there are no tabs; each tab shows with its panel under it, all open. Style with ' +
        '"partClassName": "list" (the row of tabs), "tab" (each tab button; the open one has aria-selected="true", so ' +
        '"aria-selected:" classes style it), "panels" (the box around the panels: size it here, for example "min-w-0 ' +
        'flex-auto") and "panel" (each panel; new tabs fade the shown panel in with ' +
        '"transition-opacity duration-150 starting:opacity-0"). With autoplay, the block and the pause button have ' +
        'data-state="playing" or "paused" ("data-[state=paused]:" classes). On the canvas a click on a tab opens it, and ' +
        'selecting a block opens its tab.' +
        labelsHelp(TABS_LABELS) +
        ' {n} is the tab number.',
      example: {
        type: TABS_BLOCK,
        className: TABS_CLASS,
        partClassName: { list: TABS_PARTS.list.defaultClassName, tab: TABS_PARTS.tab.defaultClassName, panel: TABS_PARTS.panel.defaultClassName },
        slots: {
          tabs: [
            {
              id: 'b_example_1',
              type: TAB_BLOCK,
              props: { label: 'Features' },
              slots: { content: [{ id: 'b_example_2', type: 'text', props: { text: 'Everything you need to start.' } }] },
            },
            {
              id: 'b_example_3',
              type: TAB_BLOCK,
              props: { label: 'Pricing' },
              slots: { content: [{ id: 'b_example_4', type: 'text', props: { text: 'Free for small teams.' } }] },
            },
          ],
        },
      },
    },
  })
}

export function tabBlock(): BlockDefinition {
  return defineBlock({
    type: TAB_BLOCK,
    label: 'Tab',
    description: 'One tab of a tabs block: its name and its content.',
    icon: 'tab',
    category: 'Interactive',
    parents: [TABS_BLOCK],
    fields: [{ name: 'label', type: 'text', label: 'Tab name', localized: true }],
    slots: {
      // Rendered inside the tab (`role="tab"`), so it takes no links or controls.
      item: {
        label: 'In the tab',
        description: 'Blocks shown in the tab itself, in place of the tab name',
        disallow: [...INTERACTIVE, TAB_BLOCK],
      },
      content: { label: 'Content' },
    },
    ai: {
      description:
        'One tab of a "tabs" block (only there). "label" is the text of its tab button; the "content" slot is its panel. ' +
        'The optional "item" slot holds blocks shown in the tab button in place of the label (a heading and a short text; ' +
        'no links or other controls). Keep "label" set: the editor shows it. ' +
        'Its className styles its own panel; the tabs block\'s "panel" part styles every panel.',
      example: {
        type: TAB_BLOCK,
        props: { label: 'Details' },
        slots: { content: [{ id: 'b_example_1', type: 'text', props: { text: 'Made of recycled steel.' } }] },
      },
    },
  })
}
