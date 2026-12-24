// `staticPages`: clears Next's cache of the site's pages when content they show changes.
//
// A static page renders once and stays. Any page can show any content (a menu links to pages, a
// list shows posts, a post shows its author), and Payload's Local API gives Next no cache tags to
// find those pages. So a change that visitors can see marks every page stale, and each one renders
// again on its next visit. Draft saves clear nothing. The Theme and the editable classes clear the
// pages themselves.

import { createHmac, timingSafeEqual } from 'node:crypto'
import { revalidatePath, revalidateTag } from 'next/cache'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, CollectionBeforeOperationHook, CollectionConfig, Config, Endpoint, Field, GlobalAfterChangeHook, GlobalBeforeOperationHook, PayloadRequest } from 'payload'

import { clearAgainAfterResponse } from './clearAgain'

export type StaticPagesOptions = {
  /**
   * More collections whose documents show on the site. The builder collections, templates, saved
   * sections, forms, uploads and every collection these point to with a relationship count already.
   */
  collections?: string[]
  /** Globals that do not show on the site. Every other global of the app clears the pages. */
  ignoreGlobals?: string[]
  /** Cache tags to clear too, for example of a sitemap. */
  tags?: string[]
}

/** Path below the API route that clears the pages, for saves outside a Next request. */
export const CLEAR_PAGES_PATH = '/builder/clear-pages'

/** Fields that change by themselves (a sign-in) and never show on a page. */
const PRIVATE_KEYS = new Set(['updatedAt', 'sessions', 'loginAttempts', 'lockUntil', 'resetPasswordToken', 'resetPasswordExpiration', 'hash', 'salt', 'apiKey', 'apiKeyIndex'])

/** A save from a job or a script is still in its database transaction: ask the site a little later. */
const OUTSIDE_DELAY_MS = 2000

type Doc = Record<string, unknown>

/** True when a document of a collection without drafts changed in a way a page can show. */
export function visibleChange(doc: Doc, previous: Doc | undefined): boolean {
  if (!previous) return true
  for (const key of new Set([...Object.keys(doc), ...Object.keys(previous)])) {
    if (!PRIVATE_KEYS.has(key) && JSON.stringify(doc[key]) !== JSON.stringify(previous[key])) return true
  }
  return false
}

/** The collections the fields point to, at any depth. */
function targetsOf(fields: readonly Field[], out: Set<string>): void {
  for (const field of fields) {
    if ((field.type === 'relationship' || field.type === 'upload') && field.relationTo) for (const slug of [field.relationTo].flat()) out.add(slug)
    if ('fields' in field && Array.isArray(field.fields)) targetsOf(field.fields as Field[], out)
    if (field.type === 'tabs') for (const tab of field.tabs) targetsOf(tab.fields, out)
    if (field.type === 'blocks') for (const block of field.blocks) targetsOf(block.fields, out)
  }
}

/** The collections whose documents can show on a page: `start`, uploads, and what those point to. */
export function shownCollections(collections: readonly CollectionConfig[], start: readonly string[]): Set<string> {
  const shown = new Set([...start, ...collections.filter((collection) => collection.upload).map((collection) => collection.slug)])
  const direct = new Set<string>()
  for (const collection of collections) if (start.includes(collection.slug)) targetsOf(collection.fields, direct)
  for (const slug of direct) shown.add(slug)
  return shown
}

const tokenOf = (secret: string) => createHmac('sha256', secret).update('payload-canvas:clear-pages').digest('hex')

function sameToken(given: string | null, expected: string): boolean {
  const [a, b] = [Buffer.from(given ?? ''), Buffer.from(expected)]
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Asks the running site to clear its pages: `revalidatePath` works only inside a Next request. */
async function askSite(req: PayloadRequest): Promise<void> {
  const { config, secret, logger } = req.payload
  const origin = config.serverURL || process.env.NEXT_PUBLIC_SERVER_URL || `http://localhost:${process.env.PORT || 3000}`
  try {
    const response = await fetch(new URL(`${config.routes.api}${CLEAR_PAGES_PATH}`, origin), { method: 'POST', headers: { 'x-builder-token': tokenOf(secret) } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch (error) {
    logger.warn(`[websiteBuilder] The site's pages were not cleared (${origin}): ${error instanceof Error ? error.message : String(error)}. Set serverURL to the address of the site. A script that runs without the site can ignore this.`)
  }
}

/** Requests that cleared already: a save that changes several documents clears once. */
const cleared = new WeakSet<object>()

function clearer(tags: readonly string[]) {
  const clear = () => {
    revalidatePath('/', 'layout')
    for (const tag of tags) revalidateTag(tag, { expire: 0 })
  }
  return {
    clear,
    forRequest(req: PayloadRequest) {
      if (req.context?.disableRevalidate || cleared.has(req)) return
      cleared.add(req)
      // The Local API without a request behind it is a job (a scheduled publish) or a script. A job
      // may run in the context of an old request, where Next drops the call without an error.
      if (req.payloadAPI !== 'local') {
        try {
          clear()
          clearAgainAfterResponse(clear)
          return
        } catch {
          // Not inside a Next request.
        }
      }
      setTimeout(() => void askSite(req), OUTSIDE_DELAY_MS).unref()
    },
  }
}

/** The public document is still published: this save only made a draft next to it. */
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

/**
 * The saves of a request that write the public document itself, not a draft next to it: an
 * unpublish, or a save without `draft`. The status alone does not tell: with a newer draft, Payload
 * hands the hooks that draft as `previousDoc`, so an unpublish looks like one draft after another.
 */
const publicSaves = new WeakMap<object, Set<string>>()

function notePublicSave(req: PayloadRequest, slug: string, args: { draft?: boolean }) {
  if (args.draft) return
  const known = publicSaves.get(req) ?? new Set<string>()
  known.add(slug)
  publicSaves.set(req, known)
}

const beforeOperation: CollectionBeforeOperationHook = ({ args, collection, operation, req }) => {
  if (operation === 'update' || operation === 'updateByID') notePublicSave(req, collection.slug, args as { draft?: boolean })
  return args
}

const beforeGlobalOperation: GlobalBeforeOperationHook = ({ args, global, operation, req }) => {
  if (operation === 'update') notePublicSave(req, `global:${global.slug}`, args as { draft?: boolean })
  return args
}

/** The hooks for a collection and a global. `run` clears the pages (tests pass their own). */
export function staticPagesHooks(run: (req: PayloadRequest) => void) {
  const afterChange: CollectionAfterChangeHook = async ({ collection, doc, operation, previousDoc, req }) => {
    if (req.context?.disableRevalidate) return doc
    if (!collection.versions?.drafts) {
      if (visibleChange(doc, previousDoc)) run(req)
    } else if (doc._status === 'published' || (operation === 'update' && publicSaves.get(req)?.has(collection.slug))) run(req)
    // The first draft after a publish looks like an unpublish here (`previousDoc` is the newest version).
    else if (previousDoc?._status === 'published' && !(await publicVersionStays(req, collection.slug, doc.id))) run(req)
    return doc
  }
  const afterDelete: CollectionAfterDeleteHook = ({ collection, doc, req }) => {
    if (!collection.versions?.drafts || doc._status === 'published') run(req)
    return doc
  }
  const afterGlobalChange: GlobalAfterChangeHook = ({ doc, req, global }) => {
    if (!global.versions?.drafts || doc._status === 'published' || publicSaves.get(req)?.has(`global:${global.slug}`)) run(req)
    return doc
  }
  return { beforeOperation, beforeGlobalOperation, afterChange, afterDelete, afterGlobalChange }
}

/**
 * The config with the hooks and the endpoint. `start`: the builder's own collections. `ownGlobals`:
 * the plugin's globals, which clear the pages themselves or never show.
 */
export function withStaticPages(config: Config, options: StaticPagesOptions, start: readonly string[], ownGlobals: readonly string[]): Config {
  const collections = config.collections ?? []
  const listed = options.collections ?? []
  for (const slug of listed) {
    if (!collections.some((collection) => collection.slug === slug)) throw new Error(`[websiteBuilder] \`staticPages.collections\` names "${slug}", which is not a collection.`)
  }
  const shown = shownCollections(collections, [...start, ...listed])
  const ignored = new Set([...ownGlobals, ...(options.ignoreGlobals ?? [])])
  const pages = clearer(options.tags ?? [])
  const hooks = staticPagesHooks((req) => pages.forRequest(req))
  const endpoint: Endpoint = {
    path: CLEAR_PAGES_PATH,
    method: 'post',
    handler: (req) => {
      if (!sameToken(req.headers.get('x-builder-token'), tokenOf(req.payload.secret))) return Response.json({ error: 'Not allowed.' }, { status: 401 })
      pages.clear()
      return Response.json({ cleared: true })
    },
  }
  return {
    ...config,
    collections: collections.map((collection) =>
      shown.has(collection.slug)
        ? {
            ...collection,
            hooks: {
              ...collection.hooks,
              beforeOperation: [...(collection.hooks?.beforeOperation ?? []), hooks.beforeOperation],
              afterChange: [...(collection.hooks?.afterChange ?? []), hooks.afterChange],
              afterDelete: [...(collection.hooks?.afterDelete ?? []), hooks.afterDelete],
            },
          }
        : collection,
    ),
    globals: (config.globals ?? []).map((global) =>
      ignored.has(global.slug) ? global : { ...global, hooks: { ...global.hooks, beforeOperation: [...(global.hooks?.beforeOperation ?? []), hooks.beforeGlobalOperation], afterChange: [...(global.hooks?.afterChange ?? []), hooks.afterGlobalChange] } },
    ),
    endpoints: [...(config.endpoints ?? []), endpoint],
  }
}
