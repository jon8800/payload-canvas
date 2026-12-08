'use client'

import NextLink from 'next/link'
import { useSyncExternalStore } from 'react'
import { filterHref } from '../../../blocks/client/filterLink'
import { textOr } from '../../../blocks/client/helpers'
import type { BlockComponentProps } from '../../render/types'
import { subscribeToUrl } from '../url'

const clientUrl = () => window.location.pathname + window.location.search
// The server does not know the URL: relative hrefs, nothing active until the client hydrates.
const serverUrl = () => null

/**
 * A link to the current page with one URL query value set, toggled or cleared. Before hydration
 * the href is relative (`?param=value`, or the page's path without its page number when the
 * route gives one), so the link works and search engines can follow it. After hydration it keeps
 * the page's other query values and marks the current filter with `aria-current="true"`. The
 * state follows client-side navigation (`subscribeToUrl`).
 *
 * With the site's link component (`clientLinks`), a click navigates on the client and keeps the
 * scroll position. On the canvas it is a plain `<a>`.
 */
export function FilterLink({ props, className, attributes, partAttributes, slots, mode, linkComponent, clientLinks }: BlockComponentProps) {
  const url = useSyncExternalStore(subscribeToUrl, clientUrl, serverUrl)
  const parsed = url === null ? null : new URL(url, 'http://localhost')
  // The page's path without its page number (`/blog` on `/blog/page/2`): `pagePath` in `loadLayoutData`.
  const basePath = typeof props.$basePath === 'string' ? props.$basePath : null
  const { href, active } = filterHref(basePath ?? parsed?.pathname ?? '', parsed?.searchParams ?? new URLSearchParams(), {
    param: textOr(props.param, ''),
    value: textOr(props.value, ''),
    multiple: props.multiple === true,
    // The page parameters of the layout's lists with their own `pageParam` (`withPageParams`).
    pageParams: Array.isArray(props.$pageParams) ? props.$pageParams.filter((item): item is string => typeof item === 'string') : [],
  })
  const site = mode === 'site'
  const A = (site ? linkComponent : undefined) ?? (clientLinks && site ? NextLink : 'a')
  // A filter changes the list, not the page: next/link keeps the scroll position. Other link
  // components may not take `scroll`, so only next/link gets it.
  const scroll = A === NextLink ? { scroll: false } : {}
  return (
    <A
      {...attributes}
      {...partAttributes.children}
      {...scroll}
      href={href}
      aria-current={url !== null && active ? 'true' : undefined}
      className={className}
    >
      {slots.children}
    </A>
  )
}
