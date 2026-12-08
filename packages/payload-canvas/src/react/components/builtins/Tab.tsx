'use client'

import { useContext } from 'react'
import { joinClasses } from '../../../blocks/client/helpers'
import type { BlockComponentProps } from '../../render/types'
import { TabsContext } from './tabsContext'
import { mergeStyle } from '../../render/style'

/**
 * One tab of a tabs block. The tabs block renders its tabs twice (see `TabsState.pass`): in the
 * tab row a tab renders its button (its "item" slot, else its label), in the panel box its panel
 * (`role="tabpanel"`, labelled by its button). Only the open tab's panel shows; the others stay in
 * the HTML. As a list (`stacked`) every panel shows, without the tab roles. Outside a tabs block
 * it renders its content in a plain element.
 */
export function Tab({ block, props, className, attributes, partAttributes, slots, mode }: BlockComponentProps) {
  const tabs = useContext(TabsContext)
  if (!tabs) {
    return (
      <div {...attributes} {...partAttributes.content} className={className}>
        {slots.content}
      </div>
    )
  }
  if (tabs.pass === 'tab') {
    const items = block.slots?.item ?? []
    const hasItem = mode === 'canvas' ? items.length > 0 : items.some((item) => !item.hidden)
    return tabs.renderTab({ id: block.id, label: props.label, item: hasItem ? slots.item : null, itemAttributes: partAttributes.item })
  }
  const order = tabs.order(block.id)
  const style = order === undefined ? undefined : { order: order + 1 }
  const panelClass = joinClasses(tabs.panelClassName, className) || undefined
  if (tabs.stacked) {
    return (
      <div {...attributes} {...partAttributes.content} data-tab-panel={block.id} className={panelClass} style={mergeStyle(attributes.style, style)}>
        {slots.content}
      </div>
    )
  }
  const closed = tabs.active !== block.id
  return (
    <div
      {...attributes}
      {...partAttributes.content}
      id={tabs.panelId(block.id)}
      role="tabpanel"
      aria-labelledby={tabs.tabId(block.id)}
      // The panel takes the focus after the tab row (WAI-ARIA tabs pattern).
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      // Tabs that can show as a list: until the page knows the width, the CSS hides closed panels
      // (only on wide screens), so small screens show every panel from the first paint.
      hidden={closed && (!tabs.stackable || tabs.stacked === false)}
      data-tab-hidden={closed && tabs.stackable ? '' : undefined}
      data-tab-panel={block.id}
      className={panelClass}
      style={mergeStyle(attributes.style, style)}
    >
      {slots.content}
    </div>
  )
}
