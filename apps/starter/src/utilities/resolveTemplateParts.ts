import { cache } from 'react'
import { getPayload, type Where } from 'payload'
import configPromise from '@payload-config'
import type { TemplatePart } from '@/payload-types'

type PartType = 'header' | 'footer' | 'custom'

async function resolve(
  partType: PartType,
  currentPath: string,
  currentCollection?: string,
  draft?: boolean,
  /** The page's language (translation demo). Builder layouts come back in it. */
  locale?: string,
) {
  const payload = await getPayload({ config: configPromise })

  const where: Where = {
    type: { equals: partType },
  }
  if (!draft) {
    where._status = { equals: 'published' }
  }

  // Only what the choice needs: the conditions, and the slugs of the pages in them.
  const { docs: parts } = await payload.find({
    collection: 'template-parts',
    where,
    limit: 0,
    depth: 1,
    draft: draft || false,
    select: { displayCondition: true },
    populate: { pages: { slug: true } },
  })
  const match = pick(parts, currentPath, currentCollection)
  if (!match) return null
  // Then the one part that shows. Its layout's documents load separately (`loadLayoutData`).
  return payload.findByID({
    collection: 'template-parts',
    id: match.id,
    depth: 0,
    draft: draft || false,
    disableErrors: true,
    ...(locale ? { locale: locale as never } : {}),
  })
}

type Candidate = Pick<TemplatePart, 'id' | 'displayCondition'>

/** The part whose display condition fits the path best. */
function pick(parts: readonly Candidate[], currentPath: string, currentCollection?: string): Candidate | null {
  // Priority 1: Specific pages match
  const specificMatch = parts.find(
    (part) =>
      part.displayCondition?.mode === 'specificPages' &&
      Array.isArray(part.displayCondition.pages) &&
      part.displayCondition.pages.some((p) => {
        const slug = typeof p === 'object' && p !== null ? p.slug : null
        return slug != null && (currentPath === `/${slug}` || currentPath === slug)
      }),
  )
  if (specificMatch) return specificMatch

  // Priority 2: Collection type match
  if (currentCollection) {
    const collectionMatch = parts.find(
      (part) =>
        part.displayCondition?.mode === 'collectionType' &&
        part.displayCondition.collectionType === currentCollection,
    )
    if (collectionMatch) return collectionMatch
  }

  // Priority 3: Exclude pages (show everywhere except listed)
  const excludeMatch = parts.find(
    (part) =>
      part.displayCondition?.mode === 'excludePages' &&
      Array.isArray(part.displayCondition.pages) &&
      !part.displayCondition.pages.some((p) => {
        const slug = typeof p === 'object' && p !== null ? p.slug : null
        return slug != null && (currentPath === `/${slug}` || currentPath === slug)
      }),
  )
  if (excludeMatch) return excludeMatch

  // Priority 4: Entire site fallback
  const entireSiteMatch = parts.find(
    (part) => part.displayCondition?.mode === 'entireSite',
  )
  return entireSiteMatch || null
}

export const resolveTemplateParts = cache(resolve)
