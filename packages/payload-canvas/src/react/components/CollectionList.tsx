import { createElement } from 'react'
import { LIST_EMPTY_SLOT, LIST_ITEM_SLOT } from '../../core'
import { LIST_PAGES_PROP, type ListPages } from '../render/lists'
import type { BlockComponentProps } from '../render/types'
import { Pager } from './Pager'
import { asText } from './placeholder'
import { CONTENTS_ATTRIBUTE } from '../render/listChildren'

const CONTENTS = { display: 'contents' } as const

/** The tag around the items: `div`, `ul` or `ol`. `none` is handled before. */
const tagOf = (as: unknown): 'div' | 'ul' | 'ol' => (as === 'ul' || as === 'ol' ? as : 'div')

/**
 * The collection list and repeat blocks. RenderLayout renders the `item` slot once per document or
 * row; this component only wraps the items (`as`: a `div`, a `ul` or an `ol`). A collection list
 * without documents shows its `empty` slot instead. Nothing on the site when both are empty. With
 * `as: 'none'` there is no wrapper: the items sit in the parent (the empty slot keeps its own
 * element, and the page links follow the items). The canvas keeps an element with
 * `display: contents` there, so the editor can still find and measure the list.
 *
 * With page links, a plain wrapper (the block element, no classes) holds two elements: the items
 * with the block's classes, and the pager. So a grid of items never makes the pager a grid cell.
 */
export function CollectionList({ block, props, className, attributes, slots, partAttributes, mode, clientLinks }: BlockComponentProps) {
  const items = slots[LIST_ITEM_SLOT]
  const empty = slots[LIST_EMPTY_SLOT]
  if (!items && !empty && mode !== 'canvas') return null
  const pages = props[LIST_PAGES_PROP] as ListPages | undefined
  const pager =
    pages && pages.links.length > 1 ? (
      <Pager
        pages={pages}
        label={asText(props.pagerLabel).trim() || 'Pages'}
        className={partAttributes.pager?.className}
        linkClassName={partAttributes.pageLink?.className}
        listId={block.id}
        // The site's link component: client-side navigation (never on the canvas).
        clientLinks={clientLinks === true && mode === 'site'}
        prevNext={props.prevNext === 'hide' || props.prevNext === 'disable' ? props.prevNext : 'none'}
        prev={{ label: asText(props.prevLabel).trim(), className: partAttributes.pagePrev?.className }}
        next={{ label: asText(props.nextLabel).trim(), className: partAttributes.pageNext?.className }}
      />
    ) : null
  // The empty slot takes its own classes (`partClassName.empty`) through its slot attributes.
  const emptyBox = empty ? <div {...partAttributes[LIST_EMPTY_SLOT]}>{empty}</div> : null
  if (props.as === 'none') {
    if (mode !== 'canvas') {
      return (
        <>
          {items}
          {emptyBox}
          {pager}
        </>
      )
    }
    return createElement('div', { ...attributes, ...partAttributes[LIST_ITEM_SLOT], [CONTENTS_ATTRIBUTE]: '', style: CONTENTS }, items, emptyBox, pager)
  }
  const list = createElement(tagOf(props.as), { ...(pager ? {} : attributes), ...partAttributes[LIST_ITEM_SLOT], className }, items, emptyBox)
  if (!pager) return list
  return (
    <div {...attributes}>
      {list}
      {pager}
    </div>
  )
}
