// Clears Next's cache of the public pages when the content they show changes.
//
// Every page is static: Next renders it once and keeps it. Any page can show any content (a menu
// links to pages, a list shows posts, a post shows its author), and Payload's Local API gives Next
// no cache tags to find those pages. So a change that visitors can see marks every page stale, and
// each page renders again on its next visit. Draft saves (autosave) never clear anything.
//
// The Theme and the editable classes clear the cache themselves (payload-canvas).
import { revalidatePath, revalidateTag } from 'next/cache'
import { after } from 'next/server'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, GlobalAfterChangeHook, PayloadRequest, Plugin } from 'payload'

import { revalidateSitePath } from '@/jobs/revalidate'

/** Collections whose documents show on the site. Add your own. A slug the project does not have is skipped. */
const SITE_COLLECTIONS = new Set([
  'pages',
  'posts',
  'template-parts',
  'builder-templates',
  'builder-sections',
  'categories',
  'tags',
  'media',
  'forms',
  'reviews',
  'users',
])

const SITE_GLOBALS = new Set(['site-settings'])

/** User fields that change with every sign-in and never show on the site. */
const PRIVATE_KEYS = new Set(['updatedAt', 'sessions', 'loginAttempts', 'lockUntil', 'resetPasswordToken', 'resetPasswordExpiration', 'hash', 'salt', 'apiKey', 'apiKeyIndex'])

type Doc = Record<string, unknown>

/** True when a document of a collection without drafts changed in a way a page can show. */
export function visibleChange(doc: Doc, previous: Doc | undefined): boolean {
  if (!previous) return true
  const keys = new Set([...Object.keys(doc), ...Object.keys(previous)])
  for (const key of keys) {
    if (PRIVATE_KEYS.has(key)) continue
    if (JSON.stringify(doc[key]) !== JSON.stringify(previous[key])) return true
  }
  return false
}

function clear() {
  revalidatePath('/', 'layout')
  revalidateTag('pages-sitemap', { expire: 0 })
  revalidateTag('posts-sitemap', { expire: 0 })
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Requests that already cleared: a save that changes several documents clears once. */
const cleared = new WeakSet<object>()

/** Marks every public page stale. */
export function clearSiteCache(req: PayloadRequest): void {
  if (req.context.disableRevalidate || cleared.has(req)) return
  cleared.add(req)
  if (req.payloadAPI !== 'local') {
    try {
      clear()
      // A page that was rendering while this save ran holds the old content, and Next would keep it.
      after(async () => {
        await wait(5_000)
        clear()
      })
      return
    } catch {
      // Not inside a Next request (see below).
    }
  }
  // A job (scheduled publish) or a script: `revalidatePath` works only inside a Next request, so ask
  // the site to do it. A little later, because this save's database transaction is still open.
  setTimeout(() => {
    revalidateSitePath('/', req, { below: true }).catch((error: unknown) => {
      req.payload.logger.warn(`The site's page cache was not cleared: ${error instanceof Error ? error.message : String(error)}`)
    })
  }, 2_000).unref()
}

/** The stored (public) document is still published: this save only made a draft next to it. */
async function publicVersionStays(req: PayloadRequest, collection: string, id: unknown): Promise<boolean> {
  const stored = (await req.payload.findByID({
    collection: collection as never,
    id: id as string,
    depth: 0,
    draft: false,
    select: { _status: true } as never,
    overrideAccess: true,
    disableErrors: true,
    req,
  })) as { _status?: unknown } | null
  return stored?._status === 'published'
}

const afterChange: CollectionAfterChangeHook = async ({ collection, doc, previousDoc, req }) => {
  if (req.context.disableRevalidate) return doc
  if (!collection.versions?.drafts) {
    if (visibleChange(doc, previousDoc)) clearSiteCache(req)
    return doc
  }
  if (doc._status === 'published') clearSiteCache(req)
  // The first draft after a publish looks like an unpublish here (`previousDoc` is the newest version).
  else if (previousDoc?._status === 'published' && !(await publicVersionStays(req, collection.slug, doc.id))) clearSiteCache(req)
  return doc
}

const afterDelete: CollectionAfterDeleteHook = ({ collection, doc, req }) => {
  if (!collection.versions?.drafts || doc._status === 'published') clearSiteCache(req)
  return doc
}

const afterGlobalChange: GlobalAfterChangeHook = ({ doc, req }) => {
  clearSiteCache(req)
  return doc
}

/** Adds the hooks. After every plugin that adds collections. */
export const siteCache =
  (): Plugin =>
  (config) => ({
    ...config,
    collections: (config.collections ?? []).map((collection) =>
      SITE_COLLECTIONS.has(collection.slug)
        ? {
            ...collection,
            hooks: {
              ...collection.hooks,
              afterChange: [...(collection.hooks?.afterChange ?? []), afterChange],
              afterDelete: [...(collection.hooks?.afterDelete ?? []), afterDelete],
            },
          }
        : collection,
    ),
    globals: (config.globals ?? []).map((global) =>
      SITE_GLOBALS.has(global.slug) ? { ...global, hooks: { ...global.hooks, afterChange: [...(global.hooks?.afterChange ?? []), afterGlobalChange] } } : global,
    ),
  })
