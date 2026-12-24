// Replaces upload/relationship IDs in block props with documents.

import { formRedirectReferences, withPublicForms, withSavedFormFields } from '../../forms/pageSync'
import { formRedirectReference, formRedirectUrl, type FormRedirectReference, type ResolveFormRedirect } from '../../forms/redirect'
import { defaultResolveLink } from './link'
import type { BuilderServerConfig } from '../../live/document'
import type { Payload, Where } from 'payload'
import { isLinkField } from '../../blocks/link'
import { cssFieldName } from '../../core/blocks'
import { uniqueBlocks } from '../../core/uniqueBlocks'
import { resolveBindings, type Block, type BlockDefinition, type Layout, type TemplateContext } from '../../core'
import { isRecord, mapFieldValues, type FieldLike, type VisitField } from './fields'
import {
  arrangeListDocs,
  attachListItems,
  isPagePath,
  listQueries,
  listRequest,
  PAGE_PARAM,
  PAGE_TOKEN,
  pageHref,
  pageLinks,
  listTotalPages,
  withMore,
  withPageParams,
  type ListPages,
  type ListQuery,
  type ListQueryParams,
} from './lists'
import type { FetchDocs, ResolveLink } from './types'
import { localeArgs, localizeLayout, type LocaleArgs, type RenderLocale } from './locale'
import { relationsOf, withRelations } from './relations'
import { savedSectionsSlugOf } from '../../blocks/builtins/sectionRef'
import { attachSections } from './sections'
import { markAbTests, withAbTestDefinitions } from '../abtests/live'

type Id = string | number
type Resolve = (collection: string, id: Id) => unknown

const isId = (value: unknown): value is Id => typeof value === 'string' || typeof value === 'number'

/** Maps one relationship/upload value (single or hasMany, plain or polymorphic). */
function mapReference(value: unknown, field: FieldLike, resolve: Resolve): unknown {
  if (Array.isArray(value)) return value.map((item) => mapReference(item, field, resolve))
  if (Array.isArray(field.relationTo)) {
    // Polymorphic values are `{ relationTo, value }`.
    if (!isRecord(value) || typeof value.relationTo !== 'string' || !isId(value.value)) return value
    return { ...value, value: resolve(value.relationTo, value.value) }
  }
  if (typeof field.relationTo !== 'string' || !isId(value)) return value
  return resolve(field.relationTo, value)
}

type LexicalNode = Record<string, unknown> & { children?: unknown; fields?: unknown }

/** A `{ relationTo, value }` pair whose value is still an ID. */
function mapRelationPair(pair: unknown, resolve: Resolve): unknown {
  if (!isRecord(pair) || typeof pair.relationTo !== 'string' || !isId(pair.value)) return pair
  return { ...pair, value: resolve(pair.relationTo, pair.value) }
}

/**
 * Maps the references inside Lexical rich text: upload and relationship nodes
 * (`{ relationTo, value }`) and internal links (`fields.doc`). Unchanged nodes keep their identity.
 */
function mapLexicalNode(node: unknown, resolve: Resolve): unknown {
  if (!isRecord(node)) return node
  let next: LexicalNode = node
  if (node.type === 'upload' || node.type === 'relationship') {
    next = mapRelationPair(node, resolve) as LexicalNode
  }
  if ((node.type === 'link' || node.type === 'autolink') && isRecord(node.fields) && node.fields.doc) {
    const doc = mapRelationPair(node.fields.doc, resolve)
    if (doc !== node.fields.doc) next = { ...next, fields: { ...node.fields, doc } }
  }
  if (Array.isArray(node.children)) {
    const children = node.children.map((child) => mapLexicalNode(child, resolve))
    if (children.some((child, i) => child !== (node.children as unknown[])[i])) next = { ...next, children }
  }
  return next
}

function mapRichText(value: unknown, resolve: Resolve): unknown {
  if (!isRecord(value) || !isRecord(value.root)) return value
  const root = mapLexicalNode(value.root, resolve)
  return root === value.root ? value : { ...value, root }
}

/** Replaces the IDs in upload, relationship and rich text values. */
function referenceVisitor(resolve: Resolve): VisitField {
  return (field, value) => {
    if (field.type === 'upload' || field.type === 'relationship') return mapReference(value, field, resolve)
    if (field.type === 'richText') return mapRichText(value, resolve)
    return value
  }
}

function mapBlocks(
  blocks: Block[],
  definitions: Map<string, BlockDefinition>,
  resolve: Resolve,
): Block[] {
  const visit = referenceVisitor(resolve)
  return blocks.map((block) => {
    const fields = definitions.get(block.type)?.fields as FieldLike[] | undefined
    const next: Block = { ...block }
    if (block.props && fields) next.props = mapFieldValues(block.props, fields, visit)
    if (block.slots) {
      next.slots = Object.fromEntries(
        Object.entries(block.slots).map(([slot, children]) => [
          slot,
          mapBlocks(children, definitions, resolve),
        ]),
      )
    }
    return next
  })
}

function lookup(docs: Map<Id, Record<string, unknown>> | undefined, id: Id): unknown {
  if (!docs) return id
  // The layout may store "5" while the database returns 5, or the other way round.
  return docs.get(id) ?? docs.get(String(id)) ?? docs.get(Number(id)) ?? id
}

/** Replaces upload/relationship IDs in block props with documents, using `fetchDocs`. Never mutates. */
export async function resolveLayoutData(
  layout: Layout,
  blocks: BlockDefinition[],
  fetchDocs: FetchDocs,
): Promise<Layout> {
  const definitions = new Map(blocks.map((definition) => [definition.type, definition]))

  // Pass 1: collect the IDs per collection.
  const wanted = new Map<string, Set<Id>>()
  mapBlocks(layout.blocks, definitions, (collection, id) => {
    const ids = wanted.get(collection) ?? new Set<Id>()
    ids.add(id)
    wanted.set(collection, ids)
    return id
  })
  if (wanted.size === 0) return layout

  // One fetch per collection.
  const entries = [...wanted]
  const results = await Promise.all(
    entries.map(([collection, ids]) => fetchDocs(collection, [...ids])),
  )
  const loaded = new Map(entries.map(([collection], i) => [collection, results[i]]))

  // Pass 2: replace the IDs.
  return {
    ...layout,
    blocks: mapBlocks(layout.blocks, definitions, (collection, id) =>
      lookup(loaded.get(collection), id),
    ),
  }
}

/** The URL of a context document from a link resolver (for the `$url` binding path). */
export function urlResolver(resolveLink: ResolveLink): (context: TemplateContext) => string | null {
  return (context) => resolveLink({ type: 'reference', reference: { relationTo: context.collection, value: context.doc } })
}

export type LoadLayoutOptions = RenderLocale & {
  /** Load drafts (draft mode). Otherwise collection lists show published documents only. */
  draft?: boolean
  /**
   * The document a template renders. Its bindings and Field blocks are resolved here. Load the
   * document with `depth: 1` (or more), so bound uploads and relationships are documents, not IDs.
   * Pass the same context to `RenderLayout`.
   */
  context?: TemplateContext | null
  /** The site's link resolver, for the `$url` binding path. `RenderLayout` resolves it otherwise. */
  resolveLink?: ResolveLink
  /**
   * The visitor (the signed-in user, or none). Related documents and collection lists load with
   * this user's access (`overrideAccess: false`), so a page never shows documents or fields the
   * visitor may not read, such as a user's email. Pass the signed-in user in draft mode and in
   * previews: without it, related drafts and documents only signed-in users may read stay IDs.
   */
  user?: unknown
  /**
   * The request's URL query (`URLSearchParams`, or a Next.js page's awaited `searchParams`).
   * Collection lists apply their `queryFilters` with it. Without it the filters are off. A route
   * that filters lists by the URL should send `noindex, follow` for filtered URLs.
   */
  query?: ListQueryParams | null
  /**
   * The page's path (`/guides`). The page links of paginated lists start with it, so the link to
   * page 1 is the bare path. Without it they are relative (`?page=2`, and `?` for page 1).
   */
  path?: string
  /**
   * Page addresses in the path, for a route such as `/blog/page/[n]`: the address of page N, with
   * a `{page}` token (`/blog/page/{page}`). Page 1 is `path` (`/blog`). Paginated lists that use
   * the `page` parameter link to these addresses and show `currentPage`; lists with their own
   * `pageParam` keep `?<param>=N`. Filter links go to `path`, so a new filter starts at page 1.
   */
  pagePath?: string
  /**
   * The page number the route read from its path (`2` for `/blog/page/2`). With `pagePath` and
   * without it, page 1. The `?page=` query is then ignored.
   */
  currentPage?: number
  /**
   * The seed of `sort: "$random"` lists: the same seed gives the same order. Default: a new seed
   * per call, so a cached page shuffles once per cache build.
   */
  randomSeed?: number
  /**
   * Also load the collection lists inside hidden blocks. Off by default: the site never renders
   * them. The canvas server turns it on, because the editor shows hidden blocks dimmed.
   */
  includeHidden?: boolean
}

/**
 * Server helper: prepares a layout for `RenderLayout` with Payload's Local API.
 * 0. Puts the current blocks of each live saved section (`sectionRef`) into the layout. The saved
 *    sections collection is read with full access: its blocks are part of the page.
 * 1. Resolves bindings, visibility conditions and Field blocks against `options.context` (when given).
 *    `<path>.$url` bindings read the relationship fields' collections from the Payload config.
 * 2. Loads every collection list's documents (`depth: 1` or the list's `depth`; published only unless `draft`), with the
 *    access of `options.user` (anonymous without it).
 * 3. Replaces upload/relationship IDs in block props with documents (one batched `find` per
 *    collection), with the access of `options.user`. A document the user may not read stays an ID.
 * 4. Gives each Form block that shows a saved form that form's fields as its children (`withSavedFormFields`).
 * 5. Keeps only the public part of each Form block's form and settings (`withPublicForms`): a form's
 *    emails never reach the browser. A redirect becomes `{ url }`: a redirect to a page gets the
 *    page's address (`resolveLink`, else the collection's `url` option), or none when the page
 *    cannot be loaded.
 */
export async function loadLayoutData(
  layout: Layout,
  blockList: BlockDefinition[] | null | undefined,
  payload: Payload,
  options?: LoadLayoutOptions,
): Promise<Layout> {
  // Without a list: the one the plugin runs with.
  const blocks = blockList ? withAbTestDefinitions(uniqueBlocks(blockList), payload.config) : ((payload.config?.custom?.websiteBuilder as Partial<BuilderServerConfig> | undefined)?.blocks ?? [])
  const draft = options?.draft ?? false
  const context = options?.context ?? null
  // Localized sites: the layout and its documents in the render's locale (render/locale.ts).
  const locale = localeArgs(options)
  // Related documents load with the visitor's access, like collection lists: the whole document
  // goes into the page, so a relationship to users (or any collection with private fields) must
  // not bring fields the visitor may not read. Unreadable documents stay IDs.
  const fetchDocs = localFetchDocs(payload, { draft, locale, user: options?.user ?? null, embedded: embeddedCollections(blocks) })
  // Live saved sections first, so their blocks get the same bindings, lists and documents.
  const sections = savedSectionsSlugOf(payload.config)
  const withSections = await attachSections(layout, blocks, savedSectionsFetch(payload, sections, fetchDocs, { draft, locale }), sections ?? undefined)
  const localized = localizeLayout(withSections, blocks, payload, options)
  // Which collection each relationship field points to, for `<path>.$url` bindings.
  const relations = relationsOf(payload)
  const bound = context
    ? resolveBindings(localized, context, blocks, {
        ...(options?.resolveLink ? { url: urlResolver(options.resolveLink) } : {}),
        relations,
      })
    : localized

  const pagePath = isPagePath(options?.pagePath) ? options.pagePath : undefined
  const currentPage = options?.currentPage ?? (pagePath ? 1 : undefined)
  const queries = listQueries(bound, context, options?.query, { includeHidden: options?.includeHidden === true, currentPage })
  const items = new Map<string, Array<Record<string, unknown>>>()
  const pages = new Map<string, ListPages>()
  const seed = options?.randomSeed ?? Math.floor(Math.random() * 4_294_967_296)
  await Promise.all(
    queries.map(async (query) => {
      const result = await findListItems(payload, query, draft, options?.user ?? null, locale)
      const docs = arrangeListDocs(result.docs, query, seed)
      items.set(query.blockId, docs)
      if (!query.page) return
      // A "Load more" list counts its batches among the loaded documents.
      const totalPages = listTotalPages(query, docs.length, result.totalPages)
      if (!pagePath) {
        const links = pageLinks(options?.query, query.page, totalPages, query.pageParam, options?.path)
        pages.set(query.blockId, withMore(links, query, docs.length, pageHref(options?.query, query.pageParam, options?.path)))
        return
      }
      // Only lists that use `page` take the path addresses: the path holds one page number. The
      // other lists stay on the current address (`/blog/page/3?reviewsPage=2`), and `?page=` is never kept.
      const here = currentPage! > 1 ? pagePath.replaceAll(PAGE_TOKEN, String(currentPage)) : options?.path
      const own = query.pageParam ? undefined : pagePath
      const rest = withoutParam(options?.query, PAGE_PARAM)
      const at = query.pageParam ? here : options?.path
      pages.set(query.blockId, withMore(pageLinks(rest, query.page, totalPages, query.pageParam, at, own), query, docs.length, pageHref(rest, query.pageParam, at, own)))
    }),
  )
  const withItems = withPageParams(attachListItems(bound, items, pages), queries, pagePath ? options?.path || pagePath.replaceAll(PAGE_TOKEN, '1') : undefined)

  // List items and repeat rows resolve their bindings in `RenderLayout`: they take the relations along.
  const loaded = await resolveLayoutData(withRelations(withItems, relations), blocks, fetchDocs)
  // A Form block that shows a saved form renders that form's fields as its own blocks.
  const withFields = withSavedFormFields(loaded)
  // A redirect to a page becomes the page's address here: the browser gets `{ url }` only.
  const redirects = await formRedirectResolver(payload, formRedirectReferences(withFields), fetchDocs, options?.resolveLink)
  // Form blocks are client components, so their props go into the page: only the public part goes.
  const publicForms = withPublicForms(withFields, formSettingsOf(payload.config), redirects)
  // Running A/B tests get their settings: without them a test renders version A only.
  return markAbTests(publicForms, payload.config, draft)
}

/** The URL query without one parameter, as `URLSearchParams`. */
function withoutParam(query: ListQueryParams | null | undefined, param: string): URLSearchParams {
  const out = new URLSearchParams()
  if (query instanceof URLSearchParams) for (const [key, value] of query) out.append(key, value)
  else if (query) for (const [key, value] of Object.entries(query)) for (const one of ([] as string[]).concat(value ?? [])) out.append(key, one)
  out.delete(param)
  return out
}

type LocalFetchOptions = {
  draft: boolean
  locale: LocaleArgs
  user?: unknown
  /** Collections whose layouts a block may render itself (`embeddedCollections`). The others load without. */
  embedded?: ReadonlySet<string>
}

/**
 * The collections a block's relationship field points to, outside link groups. A custom block may
 * render the layout of such a document (an embedded page). A link only needs the address.
 */
function embeddedCollections(blocks: readonly BlockDefinition[]): Set<string> {
  const found = new Set<string>()
  const visit = (fields: readonly FieldLike[] | undefined) => {
    for (const field of fields ?? []) {
      if (isLinkField(field)) continue
      if (field.type === 'relationship') for (const slug of [field.relationTo ?? []].flat()) found.add(slug)
      visit(field.fields)
      for (const tab of field.tabs ?? []) visit(tab.fields)
      for (const block of field.blocks ?? []) if (typeof block === 'object') visit(block.fields)
    }
  }
  for (const definition of blocks) visit(definition.fields as FieldLike[] | undefined)
  return found
}

/**
 * Leaves out what a page never needs of another builder document: the references, and, unless
 * `layout`, the generated CSS and the layout itself. A menu is a client component, so without this
 * the page carries the whole layout and stylesheet of every page the menu links to.
 */
function lightSelect(payload: Payload, collection: string, options: { layout: boolean }): { select?: never } {
  const custom = payload.config?.custom
  const field = (custom?.websiteBuilder as Partial<BuilderServerConfig> | undefined)?.collections?.[collection]?.field
  if (!field) return {}
  // `REFERENCES_CONFIG_KEY`, read by its value: this module must not import the plugin.
  const references = (custom?.websiteBuilderReferences as { field?: string } | undefined)?.field
  const select = {
    ...(references ? { [references]: false } : {}),
    ...(options.layout ? {} : { [field]: false, [cssFieldName(field)]: false }),
  }
  return Object.keys(select).length > 0 ? { select: select as never } : {}
}

/**
 * `FetchDocs` over the Local API: published documents only unless `draft`, with the access of
 * `user` (anonymous without one). A collection the user may not read gives no documents, and a
 * failed read is logged and gives none: the references stay IDs, the page still renders.
 */
function localFetchDocs(payload: Payload, { draft, locale, user, embedded }: LocalFetchOptions): FetchDocs {
  return async (collection, ids) => {
    try {
      const result = await payload.find({
        // The collection slug is dynamic, so it cannot match the generated slug union.
        collection: collection as never,
        where: publishedOnly(payload, collection, draft, { id: { in: ids } }),
        depth: 0,
        draft,
        limit: ids.length,
        pagination: false,
        // Join fields (for example media's "Used in") are not needed to render; skip their subqueries.
        joins: false,
        overrideAccess: false,
        user: user as never,
        // Read access that says no gives an empty result instead of an error.
        disableErrors: true,
        ...lightSelect(payload, collection, { layout: embedded?.has(collection) ?? false }),
        ...locale,
      })
      return new Map((result.docs as Array<Record<string, unknown>>).map((doc) => [doc.id as Id, doc]))
    } catch (error) {
      payload.logger.error({ err: error, msg: `[builder] Documents of "${collection}" failed to load. Their references stay IDs.` })
      return new Map()
    }
  }
}

/**
 * The loader for live saved sections (`sectionRef`). The plugin's saved sections collection is
 * readable only by signed-in users, but a page that shows a section shows its blocks to every
 * visitor, like the page's own layout. So that collection is read with full access, and only its
 * `blocks`. The documents and collection lists inside those blocks still load with the visitor's
 * access, like the rest of the page. Any other collection loads with `fetchDocs`. Without `slug`
 * in the config, `attachSections` asks only for the collection its `sectionRef` definition names.
 */
function savedSectionsFetch(payload: Payload, slug: string | null, fetchDocs: FetchDocs, { draft, locale }: LocalFetchOptions): FetchDocs {
  return async (collection, ids) => {
    if (slug !== null && collection !== slug) return fetchDocs(collection, ids)
    try {
      const result = await payload.find({
        collection: collection as never,
        where: publishedOnly(payload, collection, draft, { id: { in: ids } }),
        depth: 0,
        draft,
        limit: ids.length,
        pagination: false,
        select: { blocks: true } as never,
        overrideAccess: true,
        ...locale,
      })
      return new Map((result.docs as Array<Record<string, unknown>>).map((doc) => [doc.id as Id, doc]))
    } catch (error) {
      payload.logger.error({ err: error, msg: '[builder] Saved sections failed to load. They render nothing.' })
      return new Map()
    }
  }
}

/**
 * The address of a document a form redirects to: the site's link resolver, else the builder
 * collection's `url` option (`websiteBuilder({ collections: { pages: { url } } })`), else
 * `/<slug>` (`defaultResolveLink`).
 */
function documentAddress(config: { custom?: Record<string, unknown> } | undefined, resolveLink?: ResolveLink) {
  const collections = (config?.custom?.websiteBuilder as Partial<BuilderServerConfig> | undefined)?.collections
  return (relationTo: string, doc: Record<string, unknown>): string | null => {
    const link = { type: 'reference' as const, reference: { relationTo, value: doc } }
    if (resolveLink) return resolveLink(link)
    const url = collections?.[relationTo]?.url
    if (!url) return defaultResolveLink(link)
    try {
      return url(doc)
    } catch {
      return null
    }
  }
}

/**
 * Gives form redirects to documents their addresses: loads the documents that are still IDs with
 * `fetchDocs` (one find per collection), then resolves each with `documentAddress`. A document
 * that did not load (deleted, not published, not readable) has no address: no redirect.
 */
async function formRedirectResolver(
  payload: Payload,
  references: readonly FormRedirectReference[],
  fetchDocs: FetchDocs,
  resolveLink?: ResolveLink,
): Promise<ResolveFormRedirect> {
  const wanted = new Map<string, Set<Id>>()
  for (const { relationTo, value } of references) {
    if (!isId(value)) continue
    const ids = wanted.get(relationTo) ?? new Set<Id>()
    ids.add(value)
    wanted.set(relationTo, ids)
  }
  const entries = [...wanted]
  const results = await Promise.all(entries.map(([collection, ids]) => fetchDocs(collection, [...ids])))
  const loaded = new Map(entries.map(([collection], i) => [collection, results[i]]))
  const address = documentAddress(payload.config, resolveLink)
  return ({ relationTo, value }) => {
    const doc = isId(value) ? lookup(loaded.get(relationTo), value) : value
    return isRecord(doc) ? address(relationTo, doc) : null
  }
}

export type ResolveFormRedirectOptions = RenderLocale & {
  /** The site's link resolver, as for `loadLayoutData`. Without it: the collection's `url` option, else `/<slug>`. */
  resolveLink?: ResolveLink
  /** The visitor. Default: none (anonymous access). */
  user?: unknown
  /** Allow a document that is not published yet. */
  draft?: boolean
}

/**
 * Server helper: the address a form's redirect group goes to, for a route that answers a form
 * itself (for example the form route without JavaScript). Gives the same address `loadLayoutData`
 * gives the page's form: a redirect to a document gets the document's address (loaded with the
 * visitor's access, published only), a custom address is kept, and an address the browser must not
 * follow (`javascript:`) or a document that cannot be loaded gives null.
 *
 *   const url = form.confirmationType === 'redirect' ? await resolveFormRedirect(payload, form.redirect, { resolveLink }) : null
 */
export async function resolveFormRedirect(payload: Payload, redirect: unknown, options?: ResolveFormRedirectOptions): Promise<string | null> {
  const reference = formRedirectReference(redirect)
  const fetchDocs = localFetchDocs(payload, { draft: options?.draft ?? false, locale: localeArgs(options), user: options?.user ?? null })
  const resolve = await formRedirectResolver(payload, reference ? [reference] : [], fetchDocs, options?.resolveLink)
  return formRedirectUrl(redirect, resolve)
}

/**
 * The forms collection's setting names, from the plugin's server config (`BUILDER_CONFIG_KEY`,
 * read here by its value: this module must not import the live editing code). Empty without forms.
 */
function formSettingsOf(config: { custom?: Record<string, unknown> } | undefined): string[] {
  const server = config?.custom?.websiteBuilder as Partial<BuilderServerConfig> | undefined
  return server?.pageForms?.settings ?? []
}

/**
 * `where`, limited to published documents when the render is not a draft and the collection has
 * drafts. A document that was never published (`_status: 'draft'`) is in the collection's own
 * table too, so without this a page could link to it or show its picture. Such a prop stays an
 * id: a link to it has no `href`.
 */
export function publishedOnly(payload: Pick<Payload, 'collections'>, collection: string, draft: boolean, where: Where): Where {
  if (draft) return where
  const config = (payload.collections as Record<string, { config: { versions?: { drafts?: unknown } } } | undefined> | undefined)?.[collection]?.config
  return config?.versions?.drafts ? { and: [where, { _status: { equals: 'published' } }] } : where
}

/**
 * One collection list's documents. An unknown collection, a filter that matches nothing (`none`) or
 * a failed query gives an empty list.
 */
async function findListItems(
  payload: Payload,
  query: ListQuery,
  draft: boolean,
  user: unknown,
  locale: LocaleArgs,
): Promise<{ docs: Array<Record<string, unknown>>; totalPages: number }> {
  const config = (payload.collections as Record<string, { config: { versions?: { drafts?: unknown } } } | undefined>)[query.collection]?.config
  if (!config || query.none) return { docs: [], totalPages: 0 }
  const where: Where[] = []
  if (query.exclude !== undefined) where.push({ id: { not_equals: query.exclude } })
  if (query.ids) where.push({ id: { in: query.ids } })
  if (query.where) where.push(query.where)
  const request = listRequest(query)
  if (!draft && config.versions?.drafts) where.push({ _status: { equals: 'published' } })
  try {
    const result = await payload.find({
      collection: query.collection as never,
      where: where.length > 0 ? { and: where } : {},
      sort: request.sort,
      // Payload has no offset: load the skipped documents too (`arrangeListDocs` drops them).
      limit: request.limit,
      ...(request.page ? { page: request.page } : {}),
      depth: query.depth ?? 1,
      draft,
      // The visitor's access: unreadable documents and relationships stay out (or stay IDs).
      overrideAccess: false,
      user: user as never,
      // The item blocks may read the document's layout; nothing reads its references.
      ...lightSelect(payload, query.collection, { layout: true }),
      ...locale,
    })
    return { docs: result.docs as Array<Record<string, unknown>>, totalPages: result.totalPages ?? 1 }
  } catch (error) {
    payload.logger.error({ err: error, msg: `[builder] Collection list "${query.collection}" failed to load.` })
    return { docs: [], totalPages: 0 }
  }
}
