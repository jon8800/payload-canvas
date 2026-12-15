import { resolveBindings, type BlockDefinition, type Layout, type TemplateContext } from '../../core'

import { attachListItems, listQueries, resolveLayoutData, urlResolver, type ResolveLink } from '../index'
import { listTotalPages, pageHref, pageLinks, withMore, withPageParams } from '../render/lists'
import { attachSections } from '../render/sections'
import { createRestFetchDocs, fetchListPage } from './fetchDocs'

/** One shuffle per canvas: `$random` lists keep their order while someone edits. */
const CANVAS_SEED = Math.floor(Math.random() * 4_294_967_296)

/** The two layouts one canvas resolve makes. */
export type CanvasLayouts = {
  /**
   * The stored layout with the blocks of its live saved sections put in (`attachSections`), and no
   * other data loaded. Server blocks are sent from it: a block inside a saved section is not in the
   * stored layout.
   */
  sections: Layout
  /** The layout as the canvas renders it. */
  resolved: Layout
}

/**
 * The layout as the canvas renders it: bound to the template's document (when there is one),
 * collection lists loaded, and upload and relationship IDs replaced with documents (over REST).
 * Documents load in `locale` (the editor's locale), as the site loads them in the page's locale.
 */
export async function resolveCanvasLayout(...args: Parameters<typeof resolveCanvasLayouts>): Promise<Layout> {
  return (await resolveCanvasLayouts(...args)).resolved
}

/** `resolveCanvasLayout`, and the layout with the saved sections put in (see `CanvasLayouts`). */
export async function resolveCanvasLayouts(
  layout: Layout,
  context: TemplateContext | null,
  api: string,
  definitions: BlockDefinition[],
  resolveLink: ResolveLink,
  locale?: string | null,
  relations?: Record<string, Record<string, string>> | null,
  savedSections?: string | null,
): Promise<CanvasLayouts> {
  const fetchDocs = createRestFetchDocs(api, locale)
  // Live saved sections: their current blocks, shown as repeats (not editable here).
  const withSections = await attachSections(layout, definitions, fetchDocs, savedSections ?? undefined)
  const bound = context
    ? resolveBindings(withSections, context, definitions, { url: urlResolver(resolveLink), ...(relations ? { relations } : {}) })
    : withSections
  // The canvas shows hidden blocks dimmed, so their lists load too.
  const queries = listQueries(bound, context, null, { includeHidden: true })
  const lists = await Promise.all(queries.map((query) => fetchListPage(api, query, locale, CANVAS_SEED)))
  // A paginated list shows page 1 with its page links (a "Load more" list its first batch).
  const pages = new Map(
    queries.flatMap((query, i) => {
      if (!query.page) return []
      const loaded = lists[i]!.docs.length
      const links = pageLinks(null, query.page, listTotalPages(query, loaded, lists[i]!.totalPages), query.pageParam)
      return [[query.blockId, withMore(links, query, loaded, pageHref(null, query.pageParam))] as const]
    }),
  )
  const withItems = withPageParams(attachListItems(bound, new Map(queries.map((query, i) => [query.blockId, lists[i]!.docs])), pages), queries)
  return { sections: withSections, resolved: await resolveLayoutData(withItems, definitions, fetchDocs) }
}
