'use client'

// Shared by the tabs block and its tab blocks. Its own module, so both lazy chunks get the same
// context.
import { createContext, type ReactNode } from 'react'

/** What a tab block renders in the tab row: its button (or, as a list, its heading). */
export type TabItem = {
  /** The tab block's id. */
  id: string
  /** The tab's `label` prop (after bindings). */
  label: unknown
  /** The rendered "item" slot, or null when the slot is empty (the button shows the label). */
  item: ReactNode
  /** The "item" slot's attributes (the drop zone on the canvas). */
  itemAttributes?: Record<string, string>
}

export type TabsState = {
  /**
   * The tabs block renders its "tabs" slot twice: once in the tab row ("tab": each tab block renders
   * its button) and once in the panel box ("panel": each tab block renders its panel).
   */
  pass: 'tab' | 'panel'
  /** The id of the block of the open tab. */
  active: string | null
  /** The id of a tab's button, by the tab block's id. */
  tabId: (blockId: string) => string
  /** The id of a tab's panel, by the tab block's id. */
  panelId: (blockId: string) => string
  /** The classes of the tabs block's `panel` part, for every panel. */
  panelClassName?: string
  /**
   * True when the tabs show as a list (small screens with `stackBelow`): no tab roles, every panel
   * open. Null before the page knows the width (on the server, while hydrating).
   */
  stacked: boolean | null
  /** True when the tabs can show as a list: closed panels are marked for the CSS, not `hidden`. */
  stackable: boolean
  /** The CSS `order` of tab `index`'s button (`2 * index`) and panel (`+ 1`), for the list layout. */
  order: (blockId: string) => number | undefined
  /** Renders a tab's button in the tab row. Set by the tabs block. */
  renderTab: (tab: TabItem) => ReactNode
}

/** Set by the tabs block for the tab blocks in its slot. Null outside a tabs block. */
export const TabsContext = createContext<TabsState | null>(null)
