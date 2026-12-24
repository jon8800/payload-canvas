import { NotFoundMessage } from '@/components/NotFoundMessage'
import { NotFoundPage } from '@/components/NotFoundPage'
import { getSiteInfo } from '@/utilities/generateMeta'

/**
 * The site's 404 page. Next renders it in the browser (the server sends an empty error document
 * with status 404); see `SITE_404_STATUS` in components/NotFoundContent.tsx. Keep it small and do
 * not read the request here: Next puts this output into every page (see `NotFoundPage`).
 */
export default async function NotFound() {
  const site = await getSiteInfo()
  return (
    <>
      <title>{site.name ? `Page not found | ${site.name}` : 'Page not found'}</title>
      <NotFoundPage>
        <NotFoundMessage />
      </NotFoundPage>
    </>
  )
}
