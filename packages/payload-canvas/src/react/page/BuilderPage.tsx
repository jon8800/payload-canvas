// Server only. A builder document as a page, in one component: what the install guide's page route
// did by hand (read the layout, load its data, compile its CSS, render it).

import { headers } from 'next/headers'
import Link from 'next/link'
import type { Payload, Where } from 'payload'
import type { ReactNode } from 'react'

import { cssFieldName } from '../../core/blocks'
import type { BlockDefinition, Layout, TemplateContext } from '../../core/types'
import { builderConfigOf, type BuilderServerConfig } from '../../live/document'
import { codecOf } from '../../live/storage'
import { siteCssConfigOf } from '../../plugin/siteCss'
import { AbTestScript } from '../abtests/AbTestScript'
import { ClassesStyle } from '../classes/ClassesStyle'
import { isRecord } from '../render/fields'
import { defaultResolveLink } from '../render/link'
import type { ListQueryParams } from '../render/lists'
import { localeArgs, type RenderLocale } from '../render/locale'
import { RenderLayout } from '../render/RenderLayout'
import { loadLayoutData } from '../render/resolve'
import { loadTemplate } from '../render/templates'
import type { BlockComponents, LinkComponent, PageData, ResolveLink } from '../render/types'
import { ThemeStyle } from '../theme/ThemeStyle'
import { compilePageCss, pageCssLink } from './pageCss'

type Doc = Record<string, unknown>

function collectionOf(payload: Payload, collection: string): BuilderServerConfig['collections'][string] {
  const found = builderConfigOf(payload)?.collections[collection]
  if (found) return found
  throw new Error(`[payload-canvas] "${collection}" is not a builder collection. Add it to \`collections\` in websiteBuilder().`)
}

/** The signed-in user in draft mode, else null. Reads the request in draft mode only, so published pages stay static. */
async function draftUser(payload: Payload, draft: boolean): Promise<unknown> {
  if (!draft) return null
  try {
    return (await payload.auth({ headers: await headers() })).user ?? null
  } catch {
    return null
  }
}

export type LoadPageArgs = RenderLocale & {
  /** A builder collection, for example "pages". */
  collection: string
  /** The value of the `slugField`. */
  slug: string
  /** Default "slug". */
  slugField?: string
  /** Draft mode: the latest draft, with the signed-in user's access. Default: the published version, as a visitor. */
  draft?: boolean
  /** Default 1, so a template can show the document's images and relationships. */
  depth?: number
}

/**
 * The document at a slug, or null. A visitor gets it only when the collection's `read` access
 * allows it and, with drafts on, only when it is published: Payload's Local API checks neither by
 * itself.
 */
export async function loadPage<T = Doc & { id: string | number }>(payload: Payload, args: LoadPageArgs): Promise<T | null> {
  const { collection, slug, slugField = 'slug', draft = false, depth = 1 } = args
  const configs = payload.collections as Record<string, { config: { versions?: { drafts?: unknown } } } | undefined>
  const drafts = Boolean(configs[collection]?.config.versions?.drafts)
  const conditions: Where[] = [{ [slugField]: { equals: slug } }]
  if (drafts && !draft) conditions.push({ _status: { equals: 'published' } })
  const query = {
    collection: collection as never,
    where: { and: conditions },
    limit: 1,
    pagination: false,
    depth,
    draft: drafts && draft,
    joins: false as const,
    ...localeArgs(args),
  }
  const user = await draftUser(payload, draft)
  const { docs } = await payload.find({ ...query, overrideAccess: false, user: user as never, disableErrors: true })
  if (docs[0]) return docs[0] as T
  if (process.env.NODE_ENV === 'development') {
    const hidden = await payload.find({ ...query, depth: 0, overrideAccess: true })
    if (hidden.docs[0]) {
      payload.logger.warn(`[payload-canvas] "${slug}" exists in "${collection}", but ${user ? 'this user' : 'a visitor'} may not read it. Check the collection's \`access.read\`.`)
    }
  }
  return null
}

/** Links to builder documents, by the `url` option of their collection. The default of `BuilderPage`. */
function linkResolver(payload: Payload): ResolveLink {
  const collections = builderConfigOf(payload)?.collections
  return (link) => {
    const type = link.type ?? (link.url ? 'url' : 'reference')
    const reference = type === 'reference' ? link.reference : null
    const url = reference ? collections?.[reference.relationTo]?.url : undefined
    if (!url || !isRecord(reference?.value)) return defaultResolveLink(link)
    try {
      return url(reference.value)
    } catch {
      return null
    }
  }
}

export type BuilderPageProps = RenderLocale & {
  payload: Payload
  /** The document's collection, for example "pages". */
  collection: string
  /** The document, from `loadPage` or a query of your own. */
  // oxlint-disable-next-line typescript/no-explicit-any -- any generated Payload type
  doc: Record<string, any>
  /** Draft mode. */
  draft?: boolean
  /** The components of your own blocks, by block type. */
  components?: BlockComponents
  /** Default: the plugin's `blocks`. */
  blocks?: BlockDefinition[]
  /** Default: the `url` option of the linked document's collection. */
  resolveLink?: ResolveLink
  /** Default: `next/link`. */
  linkComponent?: LinkComponent
  /** Data for blocks marked with `withPageData`. */
  pageData?: PageData | null
  /** How many images of the first section load first. Default 1. */
  priorityImages?: number
  /** The address's query, for list filters and page links. Reading it makes the page dynamic. */
  query?: ListQueryParams | null
  /** The page's path, for the page links of lists. */
  path?: string
  /** Shown when neither the document nor its template has blocks. */
  children?: ReactNode
}

type PageLayout = { layout: Layout; css: string | null; context: TemplateContext | null }

/** The document's layout: its template's when the collection uses templates, else its own. */
async function layoutOf({ payload, collection, doc, draft = false, ...locale }: BuilderPageProps): Promise<PageLayout> {
  const config = collectionOf(payload, collection)
  const template = await loadTemplate(payload, { ...localeArgs(locale), collection, doc, draft } as Parameters<typeof loadTemplate>[1])
  if (template) return { layout: template.layout, css: template.css, context: { collection, doc } }
  const stored: unknown = doc[cssFieldName(config.field)]
  const css = isRecord(stored) && typeof stored.css === 'string' ? stored.css : null
  return { layout: codecOf(config).decode(doc[config.field]), css, context: null }
}

/**
 * Renders a builder document: its template or its own layout, with its data, links and stylesheet.
 *
 *   const page = await loadPage(payload, { collection: 'pages', slug, draft })
 *   if (!page) notFound()
 *   return <BuilderPage payload={payload} collection="pages" doc={page} draft={draft} />
 *
 * One layout per page. A page with a builder header and footer around it needs one stylesheet for
 * all three: use `loadLayoutData`, `compilePageCss` and `RenderLayout` there.
 */
export async function BuilderPage(props: BuilderPageProps) {
  const { payload, draft = false, linkComponent = Link as LinkComponent } = props
  const { layout, css: storedCss, context } = await layoutOf(props)
  if (layout.blocks.length === 0) return props.children ?? null
  const blocks = props.blocks ?? siteCssConfigOf(payload)?.blocks
  const resolveLink = props.resolveLink ?? linkResolver(payload)
  const loaded = await loadLayoutData(layout, blocks, payload, {
    ...localeArgs(props),
    draft,
    context,
    resolveLink,
    user: await draftUser(payload, draft),
    query: props.query,
    path: props.path,
  })
  // From the loaded layout, so the classes of live saved sections are in it.
  const css = await compilePageCss(payload, [{ layout: loaded, css: storedCss }])
  // In draft mode the CSS changes with every edit, so it stays in the page.
  const pageCss = draft ? { css } : await pageCssLink(payload, css)
  return (
    <RenderLayout
      layout={loaded}
      blocks={blocks}
      components={props.components}
      resolveLink={resolveLink}
      linkComponent={linkComponent}
      context={context}
      pageData={props.pageData}
      priorityImages={props.priorityImages}
      {...pageCss}
    />
  )
}

export type BuilderHeadProps = {
  /** The Payload instance, or the promise `getPayload` returns. */
  payload: Payload | Promise<Payload>
}

/**
 * For the site's `<head>`, after your CSS: the theme (`ThemeStyle`), the editable classes
 * (`ClassesStyle`) and, while an A/B test needs it, the file that counts its goals (`AbTestScript`).
 */
export function BuilderHead({ payload }: BuilderHeadProps) {
  return (
    <>
      <ThemeStyle payload={payload} />
      <ClassesStyle payload={payload} />
      <AbTestScript payload={payload} />
    </>
  )
}
