'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'

import { loadNotFoundPage } from '@/components/notFoundAction'

/**
 * Shows `children` (the 404 message), then the whole 404 page with the site's header and footer.
 *
 * Next puts the output of `not-found.tsx` into every page of its segment, also pages that exist.
 * With the header, the footer and their styles in it, that made every page about 200 KB larger, and
 * reading the request there made every page render on each visit. So the page loads the rest only
 * when it is shown.
 */
export function NotFoundPage({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [page, setPage] = useState<ReactNode>(null)
  useEffect(() => {
    let cancelled = false
    loadNotFoundPage(pathname, document.referrer).then(
      (next) => {
        if (!cancelled) setPage(next)
      },
      // The message stays.
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [pathname])
  return page ?? children
}
