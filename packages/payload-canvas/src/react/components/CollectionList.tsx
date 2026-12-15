import { createElement } from 'react'
import { LIST_EMPTY_SLOT, LIST_ITEM_SLOT } from '../../core'
import { LIST_PAGES_PROP, type ListPages } from '../render/lists'
import type { BlockComponentProps } from '../render/types'
import { DEFAULT_MORE_STATUS, MoreList } from './MoreList'
import { moreRevealOf } from './moreReveal'
import { Pager } from './Pager'
import { asText } from './placeholder'
import { CONTENTS_ATTRIBUTE } from '../render/listChildren'

const CONTENTS = { display: 'contents' } as const

/** The tag around the items: `div`, `ul` or `ol`. `none` is handled before. */
const tagOf = (as: unknown): 'div' | 'ul' | 'ol' => (as === 'ul' || as === 'ol' ? as : 'div')

/** The elements one item renders: the item slot's blocks that are not hidden. At least 1. */
const rootsOf = (block: BlockComponentProps['block']) => Math.max((block.slots?.[LIST_ITEM_SLOT] ?? []).filter((child) => !child.hidden).length, 1)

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
 * A "Load more" list (`paginate: "more"`) has the same wrapper, with the button in the `pager` box
 * (`MoreList`).
 */
export function CollectionList({ block, props, className, attributes, slots, partAttributes, mode, clientLinks }: BlockComponentProps) {
  const items = slots[LIST_ITEM_SLOT]
  const empty = slots[LIST_EMPTY_SLOT]
  if (!items && !empty && mode !== 'canvas') return null
  const pages = props[LIST_PAGES_PROP] as ListPages | undefined
  // "Load more" (`paginate: "more"`): every loaded item, the ones past the shown batches hidden.
  const more = pages?.more
  if (more && items) {
    const label = asText(props.moreLabel).trim() || 'Load more'
    const status = asText(props.moreStatus).trim() || DEFAULT_MORE_STATUS
    const buttonClassName = partAttributes.loadMore?.className
    if (props.as === 'none') {
      // No element of its own to hide items in: the shown items, and a link to one batch more.
      const shown = Array.isArray(items) ? items.slice(0, more.shown) : items
      const link =
        more.shown < more.total && pages.next ? (
          <div {...partAttributes.pager}>
            <a href={pages.next} data-load-more="" className={buttonClassName}>
              {label}
            </a>
          </div>
        ) : null
      if (mode !== 'canvas') {
        return (
          <>
            {shown}
            {link}
          </>
        )
      }
      return createElement('div', { ...attributes, ...partAttributes[LIST_ITEM_SLOT], [CONTENTS_ATTRIBUTE]: '', style: CONTENTS }, shown, link)
    }
    return (
      <div {...attributes}>
        <MoreList
          key={`${more.shown}/${more.total}`}
          tag={tagOf(props.as)}
          listProps={{ ...partAttributes[LIST_ITEM_SLOT], className }}
          more={more}
          roots={rootsOf(block)}
          next={pages.next}
          hrefs={more.hrefs}
          label={label}
          status={status}
          buttonClassName={buttonClassName}
          boxProps={partAttributes.pager}
          canvas={mode === 'canvas'}
          reveal={moreRevealOf(props.moreReveal)}
        >
          {items}
        </MoreList>
      </div>
    )
  }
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
