'use client'

import { createElement, useId, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { ListMore } from '../render/lists'

/** Hidden from the eye, read by screen readers (the status line). */
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

const noSubscribe = () => () => {}

/** False on the server and while hydrating, true after: the button becomes a real button then. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  )

/** The status line's words: `{count}` items just shown, `{shown}` shown in all, `{total}` loaded. */
export const DEFAULT_MORE_STATUS = '{count} more shown, {shown} of {total}'

/** `{count}`, `{shown}` and `{total}` in a status template. */
export function moreStatusText(template: string, values: { count: number; shown: number; total: number }): string {
  return template.replace(/\{(count|shown|total)\}/g, (_, key: 'count' | 'shown' | 'total') => String(values[key]))
}

export type MoreListProps = {
  /** The element around the items: `div`, `ul` or `ol`. */
  tag: 'div' | 'ul' | 'ol'
  /** The items element's attributes: its classes and the editor's slot attributes. */
  listProps: Record<string, unknown>
  /** The items: one element per item root, in order. */
  children: ReactNode
  /** Shown, batch and total counts (`ListPages.more`). */
  more: ListMore
  /** Elements each item renders (the item slot's blocks): the list hides by element. */
  roots: number
  /** The address that shows one batch more without JavaScript (`ListPages.next`). */
  next?: string
  /** The address that shows each number of batches, from 1 (`ListMore.hrefs`): the address follows the button. */
  hrefs?: string[]
  /** The button's text. */
  label: string
  /** The status line read after each press (`{count}`, `{shown}`, `{total}`). */
  status: string
  /** The `loadMore` part's classes (the button). */
  buttonClassName?: string
  /** The `pager` part's attributes (the box around the button). */
  boxProps?: Record<string, unknown>
  /** On the canvas: the address never changes. */
  canvas?: boolean
}

/**
 * A collection list with a "Load more" button (`paginate: "more"`). Every loaded item is in the
 * page; the ones past `shown` are hidden with a scoped `display: none`, so search engines see them
 * all and their pictures (lazy) load only when they show. A press shows one batch more in place:
 * focus moves to the first new item, a status line tells screen readers how many came, and the
 * address takes the new number of batches (`?page=3`), so a reload keeps them. Without JavaScript
 * the button is a link to the address with one batch more, which the server renders the same way.
 */
export function MoreList({ tag, listProps, children, more, roots, next, hrefs, label, status, buttonClassName, boxProps, canvas }: MoreListProps) {
  const id = useId()
  const listId = `more${id.replace(/[^\w-]/g, '')}`
  // The parent keys this component by the server's counts, so a new render from the server (a
  // filter, another address) starts again from its count.
  const [shown, setShown] = useState(more.shown)
  const [message, setMessage] = useState('')
  const hydrated = useHydrated()

  const step = Math.max(more.batch, 1)
  const showMore = () => {
    const before = shown
    const after = Math.min(before + step, more.total)
    if (after <= before) return
    // Show them now, so focus can move to the first new item (the button may be gone).
    flushSync(() => {
      setShown(after)
      setMessage(moreStatusText(status, { count: after - before, shown: after, total: more.total }))
    })
    const item = document.getElementById(listId)?.children[before * Math.max(roots, 1)] as HTMLElement | undefined
    if (item) {
      if (!item.hasAttribute('tabindex') && item.tabIndex < 0) item.setAttribute('tabindex', '-1')
      item.focus({ preventScroll: true })
    }
    const href = hrefs?.[Math.ceil(after / step) - 1]
    if (!canvas && href) {
      try {
        window.history.replaceState(window.history.state, '', new URL(href, window.location.href).href)
      } catch {
        // A sandboxed frame: the list still shows them.
      }
    }
  }

  const hideFrom = shown * Math.max(roots, 1)
  const left = shown < more.total
  const css = left ? `[data-list-more="${listId}"]>:nth-child(n+${hideFrom + 1}){display:none!important}` : ''
  const button = !left
    ? null
    : hydrated
      ? createElement('button', { type: 'button', 'aria-controls': listId, 'data-load-more': '', className: buttonClassName, onClick: showMore }, label)
      : createElement('a', { href: next ?? '?', 'data-load-more': '', className: buttonClassName }, label)
  return (
    <>
      {css && <style>{css}</style>}
      {createElement(tag, { ...listProps, id: listId, 'data-list-more': listId }, children)}
      {button && <div {...boxProps}>{button}</div>}
      <output style={VISUALLY_HIDDEN}>{message}</output>
    </>
  )
}
