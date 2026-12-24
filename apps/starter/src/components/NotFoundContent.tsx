import { Suspense } from 'react'
import { draftMode, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { SiteFrame } from '@/components/BuilderContent'
import { NotFoundMessage } from '@/components/NotFoundMessage'

/**
 * How a site page answers a missing document.
 *
 * Next 16 limitation: Next cannot server-render `notFound()` thrown by a page. Its not-found
 * boundary works only in the browser, so the server sends an empty error document
 * (`<html id="__next_error__">`) and the browser then renders `(frontend)/not-found.tsx`.
 * `app/global-not-found.tsx` does not help: it covers only URLs that match no route, and the
 * `[...slug]` catch-all matches every URL.
 * - `true` (chosen): `notFound()` at once. Real HTTP 404 status for crawlers, link checkers and
 *   monitoring; the styled page (site header and footer) needs JavaScript.
 * - `false`: the page renders the 404 content itself and throws `notFound()` inside a Suspense
 *   boundary. Complete HTML without JavaScript and `noindex`, but HTTP status 200 (a soft 404).
 */
const SITE_404_STATUS = true

/** The 404 body inside the site frame (header part, footer part). Server-rendered. */
export async function NotFoundContent({ pathname }: { pathname?: string }) {
  const { isEnabled: draft } = await draftMode()
  const path = pathname ?? ((await headers()).get('x-pathname') || '/')

  return (
    <SiteFrame pathname={path} draft={draft}>
      <NotFoundMessage />
    </SiteFrame>
  )
}

function NotFoundSignal(): null {
  notFound()
}

/** What a site page returns for a missing document. See `SITE_404_STATUS`. */
export function MissingPage({ pathname }: { pathname: string }) {
  if (SITE_404_STATUS) notFound()
  return (
    <>
      <NotFoundContent pathname={pathname} />
      <Suspense fallback={null}>
        <NotFoundSignal />
      </Suspense>
    </>
  )
}
