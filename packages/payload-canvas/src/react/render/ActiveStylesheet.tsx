'use client'

import { useLayoutEffect } from 'react'

/**
 * React precedence group of the page stylesheets. React puts a group in the `<head>` after the
 * groups it met before, so the page CSS comes after the site's CSS, the theme and the classes, as
 * the `<style>` tag in the body did.
 */
export const PAGE_CSS_PRECEDENCE = 'payload-canvas-page'

/** How many shown pages use each stylesheet. A sheet two pages share stays on while one shows. */
const shown = new Map<string, number>()

function sheetFor(href: string): HTMLLinkElement | null {
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
    if (link.getAttribute('href') === href) return link
  }
  return null
}

/**
 * A page's generated CSS as a `<link>` (see `pageCssLink` in `/server`), switched off while its
 * page is hidden. React puts the link in the `<head>` and, on a navigation, waits for the file
 * before it shows the page.
 *
 * With Cache Components, Next.js keeps recent pages mounted after a navigation, hidden inside
 * React `<Activity>`. Their stylesheets stay in the document and still apply: the plain utilities
 * of the hidden page (`flex-col`) then undo the breakpoint utilities of the shown page
 * (`sm:flex-row`). React runs effect cleanups when it hides an `<Activity>` and runs the effects
 * again when it shows it, so the link turns itself off with `media="not all"` and back on.
 *
 * The server HTML has no `media`, so the CSS applies before hydration.
 */
export function ActiveStylesheet({ href }: { href: string }) {
  useLayoutEffect(() => {
    shown.set(href, (shown.get(href) ?? 0) + 1)
    sheetFor(href)?.removeAttribute('media')
    return () => {
      const left = (shown.get(href) ?? 1) - 1
      if (left > 0) {
        shown.set(href, left)
        return
      }
      shown.delete(href)
      const link = sheetFor(href)
      if (link) link.media = 'not all'
    }
  }, [href])
  return <link rel="stylesheet" href={href} precedence={PAGE_CSS_PRECEDENCE} />
}
