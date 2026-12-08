'use client'

import NextLink from 'next/link'
import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import type { ListPages } from '../render/lists'

/** Newer and Older links around the numbers: none, hidden at the ends, or disabled at the ends. */
export type PrevNextMode = 'none' | 'hide' | 'disable'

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
  /** Newer and Older links (the list's `prevNext`). Default none. */
  prevNext?: PrevNextMode
  /** The Newer link's text and classes (the `pagePrev` part). */
  prev?: { label: string; className?: string }
  /** The Older link's text and classes (the `pageNext` part). */
  next?: { label: string; className?: string }
}

/** The list whose page link was clicked, and the page it asked for. */
type PendingScroll = { listId: string; page: number }

/**
 * The list whose page link was clicked. The new page may be another route (`/blog` to
 * `/blog/page/2`), so the pager that scrolls can be a new one: module state survives that. A
 * copy waits in `sessionStorage` for a navigation that loads the whole page (a router fallback).
 */
let pendingScroll: PendingScroll | null = null

const STORAGE_KEY = 'payload-canvas:pager-scroll'
/** How long a stored request counts, in ms: only a page load right after the click. */
const STORAGE_TTL = 10_000

function rememberScroll(pending: PendingScroll): void {
  pendingScroll = pending
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...pending, at: Date.now() }))
  } catch {
    // Storage off (private mode, a full quota): client navigation still scrolls.
  }
}

/** The pending request for this list and page, taken (it scrolls once). */
function takeScroll(listId: string, page: number): boolean {
  let stored: (PendingScroll & { at?: number }) | null = null
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    stored = raw ? (JSON.parse(raw) as PendingScroll & { at?: number }) : null
  } catch {
    stored = null
  }
  const fresh = stored && typeof stored.at === 'number' && Date.now() - stored.at < STORAGE_TTL ? stored : null
  const pending = pendingScroll ?? fresh
  if (pending?.listId !== listId || pending.page !== page) return false
  pendingScroll = null
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to clean.
  }
  return true
}

/**
 * Where `scrollIntoView` puts the element's top, in pixels from the top of the screen: its
 * `scroll-margin-top` plus the page's `scroll-padding-top` (room for a sticky header).
 */
const scrollOffsetOf = (element: Element) =>
  (Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0) + (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)

/** Scrolls the list's top to the top of the screen, and again if the page moved it meanwhile. */
function scrollToList(list: HTMLElement): void {
  const again = () => {
    if (list.isConnected && Math.abs(list.getBoundingClientRect().top - scrollOffsetOf(list)) > 1) list.scrollIntoView({ block: 'start' })
  }
  list.scrollIntoView({ block: 'start' })
  // After the router and page transitions are done with the scroll position. A timer too: a tab
  // in the background gets no animation frames.
  requestAnimationFrame(again)
  setTimeout(again, 150)
}

/**
 * The page links under a paginated collection list. Plain `<a href>` links, so they work without
 * JavaScript and search engines follow them. With `clientLinks` they are next/link links that
 * keep the scroll position; when the new page shows, the top of the list scrolls to the top of the
 * screen, also when the address is another route (`pagePath`) or the router loads the whole page.
 * A sticky header keeps its room with `scroll-margin-top` on the list or `scroll-padding-top` on the page. With `prevNext`, a Newer
 * link (`rel="prev"`) comes before the numbers and an Older link (`rel="next"`) after them; at the
 * ends they are left out (`hide`) or a `<span aria-disabled="true">`.
 */
export function Pager({ pages, label, className, linkClassName, listId, clientLinks, prevNext = 'none', prev, next }: PagerProps) {
  const ref = useRef<HTMLElement>(null)
  // After every render: the new page may reuse this pager (same route) or mount a new one. It
  // scrolls once the clicked page shows.
  useEffect(() => {
    if (!pendingScroll && typeof sessionStorage === 'undefined') return
    if (!takeScroll(listId, pages.current)) return
    // The list: the wrapper around the items and this pager (the parent block with `as: none`).
    const list = ref.current?.parentElement
    if (list) scrollToList(list)
  })
  const A = clientLinks ? NextLink : 'a'
  // A plain click on another page: the browser opens nothing new, next/link navigates.
  const own = (page: number, current: boolean) =>
    clientLinks
      ? {
          scroll: false,
          onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            if (!current && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) rememberScroll({ listId, page })
          },
        }
      : {}
  const step = (href: string | undefined, page: number, rel: 'prev' | 'next', part: { label: string; className?: string } | undefined): ReactNode => {
    if (prevNext === 'none') return null
    const text = part?.label || (rel === 'prev' ? 'Newer' : 'Older')
    if (href) {
      return (
        <A {...own(page, false)} href={href} rel={rel} data-page-step={rel} className={part?.className}>
          {text}
        </A>
      )
    }
    if (prevNext !== 'disable') return null
    return (
      <span aria-disabled="true" data-page-step={rel} className={part?.className}>
        {text}
      </span>
    )
  }
  return (
    <nav ref={ref} aria-label={label} className={className}>
      {step(pages.previous, pages.current - 1, 'prev', prev)}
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
      {step(pages.next, pages.current + 1, 'next', next)}
    </nav>
  )
}
