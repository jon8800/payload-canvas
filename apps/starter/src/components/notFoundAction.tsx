'use server'

import { NotFoundContent } from '@/components/NotFoundContent'
import { recordNotFound } from '@/lib/recordNotFound'

/** The 404 page with the site's header and footer, for `NotFoundPage`. Counts the visit in the 404 log. */
export async function loadNotFoundPage(pathname: string, referrer: string) {
  const path = typeof pathname === 'string' && pathname.startsWith('/') ? pathname.slice(0, 500) : '/'
  recordNotFound(path, typeof referrer === 'string' ? referrer.slice(0, 2_000) : null)
  return <NotFoundContent pathname={path} />
}
