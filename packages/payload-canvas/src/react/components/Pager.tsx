'use client'

import NextLink from 'next/link'
import { Fragment, useEffect, useRef, type MouseEvent } from 'react'
import type { ListPages } from '../render/lists'

export type PagerProps = {
  pages: ListPages
  label: string
  /** The `pager` part's classes (the `<nav>`). */
  className?: string
  /** The `pageLink` part's classes (each link). */
  linkClassName?: string
  /** The list block's id: after a page link's navigation, the pager of this list scrolls it into view. */
  listId: string
  /** Navigate on the client (next/link) instead of loading the page (`clientLinks`, on the site). */
  clientLinks?: boolean
}

/**
 * The list whose page link was clicked. The new page may be another route (`/blog` to
 * `/blog/page/2`), so the pager that scrolls can be a new one: module state survives that.
 */
let pendingScroll: { listId: string; page: number } | null = null

/**
 * The page links under a paginated collection list. Plain `<a href>` links, so they work without
 * JavaScript and search engines follow them. With `clientLinks` they are next/link links that
 * keep the scroll position; when the new page shows, the top of the list scrolls into view if it
 * is above the screen. A sticky header can keep its room with `scroll-margin-top` on the list.
 */
export function Pager({ pages, label, className, linkClassName, listId, clientLinks }: PagerProps) {
  const ref = useRef<HTMLElement>(null)
  // After every render: the new page may reuse this pager (same route) or mount a new one. It
  // scrolls once the clicked page shows.
  useEffect(() => {
    if (pendingScroll?.listId !== listId || pendingScroll.page !== pages.current) return
    pendingScroll = null
    // The list: the wrapper around the items and this pager (the parent block with `as: none`).
    const list = ref.current?.parentElement
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' })
  })
  const A = clientLinks ? NextLink : 'a'
  // A plain click on another page: the browser opens nothing new, next/link navigates.
  const own = (page: number, current: boolean) =>
    clientLinks
      ? {
          scroll: false,
          onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            if (!current && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) pendingScroll = { listId, page }
          },
        }
      : {}
  return (
    <nav ref={ref} aria-label={label} className={className}>
      {pages.links.map((link) => (
        <Fragment key={link.page}>
          {link.gapBefore && (
            <span data-page-gap="" aria-hidden="true">
              …
            </span>
          )}
          <A {...own(link.page, link.current)} href={link.href} aria-current={link.current ? 'page' : undefined} className={linkClassName}>
            {link.page}
          </A>
        </Fragment>
      ))}
    </nav>
  )
}
