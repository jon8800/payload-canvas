// What every builder tool needs: the site's blocks and collections, the documents' locales, the
// layout people see now, and commits to the live session as the AI collaborator.

import type { PayloadRequest, SanitizedCollectionConfig } from 'payload'
import { z } from 'zod'

import { defaultBlocks } from '../blocks'
import { DEFAULT_TEMPLATES_SLUG, TEMPLATE_LAYOUT_FIELD, withoutBoundRequired } from '../core/bindings'
import { checkSectionVariants, getBlockDefinition, sectionsWithDefaultClassNames } from '../core/blocks'
import { blocksWithBuilderConditions } from '../core/conditions'
import { localeSettingsOf, localizedKeys } from '../core/locale'
import { payloadBlocksProblems, type PayloadBlocksStorage } from '../core/payloadBlocks'
import { sectionsThatFit } from '../core/sections'
import { normalizeLayout, walkBlocks } from '../core/tree'
import type { Block, BlockDefinition, Layout, LocaleSettings, Operation, SectionDefinition } from '../core/types'
import { actorFromUser, type LiveDocStore, userLabel } from '../live/apply'
import { canEditDesign } from '../live/contentMode'
import { builderConfigOf } from '../live/document'
import { DRAFT_NOT_READABLE_MESSAGE, liveReadProblem, withLiveReadCheck } from '../live/draftAccess'
import { fieldRegistryOf, propAccessCheck } from '../live/fieldChecks'
import { liveRuntimeOf } from '../live/runtime'
import type { CommitResult } from '../live/session'
import { blocksAccessProblem, codecOf, withBlocksReadCheck } from '../live/storage'
import type { LiveActor } from '../live/types'
import { FORM_FIELDS_FIELD } from '../plugin/forms'
import { storedLayout } from '../plugin/hook'
import { listableCollections, prepareBlocks } from '../plugin/listCollections'
import { DEFAULT_SAVED_SECTIONS_SLUG, loadSavedSections, savedSectionsConfigOf } from '../plugin/sections'
import { contextOnlyWarnings, touchedIds } from './shared'
import type { BuilderMcpCollection, BuilderMcpToolsOptions, McpToolResult } from './types'

export function text(value: unknown): McpToolResult {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }
}

export function fail(message: string, details?: unknown): McpToolResult {
  const body = details === undefined ? `Error: ${message}` : `Error: ${message}\n${JSON.stringify(details)}`
  return { content: [{ type: 'text', text: body }], isError: true }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A collection's config by slug. Loose: an app's generated types allow only its own slugs. */
export function collectionConfig(req: PayloadRequest, collection: string): SanitizedCollectionConfig | undefined {
  return (req.payload.collections as Record<string, { config: SanitizedCollectionConfig } | undefined>)[collection]?.config
}

/**
 * The document's locales: the plugin's setting for the collection (it may turn localization off),
 * else Payload's `localization`. Null when the layout is not localized.
 */
export function localizationOf(req: PayloadRequest, collection: string): LocaleSettings | null {
  const plugin = builderConfigOf(req.payload)?.collections[collection]
  if (plugin && 'localization' in plugin) return plugin.localization ?? null
  return localeSettingsOf(req.payload.config.localization)
}

/** Reads the tool's `locale` argument. A string error when the locale is unknown. */
export function localeArgOf(req: PayloadRequest, collection: string, value: unknown): { settings: LocaleSettings | null; locale: string | null } | string {
  const settings = localizationOf(req, collection)
  if (value === undefined || value === null || value === '') return { settings, locale: null }
  if (typeof value !== 'string') return '`locale` must be a locale code.'
  if (value === 'all') return { settings, locale: 'all' }
  if (!settings) return `This document has no locales. Leave out \`locale\`.`
  if (!settings.locales.includes(value)) return `Unknown locale "${value}". Use one of: ${settings.locales.join(', ')}.`
  return { settings, locale: value }
}

/** The localized props of the block types a layout uses: `{ heading: ['text'] }`. */
export function localizedPropsOf(layout: Layout, blocks: readonly BlockDefinition[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  walkBlocks(layout, (block) => {
    if (out[block.type]) return
    const keys = [...localizedKeys(getBlockDefinition(blocks, block.type))]
    if (keys.length > 0) out[block.type] = keys
  })
  return out
}

export function hasDrafts(req: PayloadRequest, collection: string): boolean {
  return Boolean(collectionConfig(req, collection)?.versions?.drafts)
}

/** The latest draft of a document, read as the request's user. */
export async function loadDraft(req: PayloadRequest, collection: string, id: string): Promise<Record<string, unknown>> {
  return (await req.payload.findByID({
    collection: collection as never,
    id,
    depth: 0,
    draft: hasDrafts(req, collection),
    overrideAccess: false,
    user: req.user,
    req,
  })) as Record<string, unknown>
}

/** The collection's own Payload blocks field (the block types it holds), or undefined for a JSON layout. */
export function storageOf(req: PayloadRequest | undefined, collection: string): PayloadBlocksStorage | undefined {
  return req?.payload?.config ? builderConfigOf(req.payload)?.collections[collection]?.payloadBlocks : undefined
}

/** Why a Payload blocks field cannot store `list` (the first problem), else null. JSON layouts store everything. */
export function sectionProblem(req: PayloadRequest | undefined, collection: string, list: Block[]): string | null {
  const storage = storageOf(req, collection)
  return storage ? (payloadBlocksProblems({ version: 1, blocks: list }, storage)[0] ?? null) : null
}

/** The sections, and their variants, the collection's layout can store. */
export function sectionsFor(req: PayloadRequest | undefined, collection: string, list: SectionDefinition[]): SectionDefinition[] {
  return storageOf(req, collection) ? sectionsThatFit(list, (b) => sectionProblem(req, collection, b) === null) : list
}

export type McpContext = ReturnType<typeof createMcpContext>

export function createMcpContext(options: BuilderMcpToolsOptions) {
  const templateTargets = Object.entries(options.collections).filter(([, c]) => c.templates).map(([slug]) => slug)
  const templatesSlug = templateTargets.length > 0 ? (options.templates?.slug ?? DEFAULT_TEMPLATES_SLUG) : null
  const listable = listableCollections(options.collections, options.listCollections)
  // The same block list the plugin validates against (collection list: the collections with a url
  // and `listCollections`; the live saved section block, which the plugin adds when saved sections are on;
  // simple `admin.condition` functions as JSON rules, so a hidden field is not required).
  const appBlocks = blocksWithBuilderConditions(prepareBlocks(options.blocks ?? defaultBlocks(), listable, DEFAULT_SAVED_SECTIONS_SLUG))
  /**
   * The block list of a request: the plugin's own (forms on pages completed: the Form block's
   * settings and the field blocks of the forms collection), else the app's list.
   */
  const blocksOf = (req: PayloadRequest | undefined): BlockDefinition[] => (req?.payload?.config ? builderConfigOf(req.payload)?.blocks : undefined) ?? appBlocks
  /** The block types a collection's layout can hold: a Payload blocks field's own, else the whole list. */
  const blocksFor = (req: PayloadRequest | undefined, collection: string): BlockDefinition[] =>
    (storageOf(req, collection)?.blocks as BlockDefinition[] | undefined) ?? blocksOf(req)
  // A section block without a className gets its type's default classes, as in the plugin.
  // Variants stay under their section (core/sections.ts); insertSection takes `variant`.
  checkSectionVariants(options.sections ?? [])
  const sections = sectionsWithDefaultClassNames(options.sections ?? [], appBlocks)
  const collections: Record<string, BuilderMcpCollection> = templatesSlug
    ? { ...options.collections, [templatesSlug]: { field: TEMPLATE_LAYOUT_FIELD } }
    : options.collections
  const slugs = Object.keys(collections)
  if (slugs.length === 0) throw new Error('[builderMcpTools] `collections` is empty.')
  // Forms have their own tools; their builder field is the form-builder plugin's `fields` blocks field.
  const formsSlug = options.forms ? ((options.forms === true ? undefined : options.forms.collection) ?? 'forms') : null
  const fieldOf = (collection: string) => (collection === formsSlug ? FORM_FIELDS_FIELD : (collections[collection]?.field ?? 'layout'))
  const apiKeyCollection = options.apiKeyCollection ?? 'payload-mcp-api-keys'
  const keyNames = new Map<string, { name: string | null; at: number }>()

  const collectionEnum = z
    .enum(slugs as [string, ...string[]])
    .describe(
      `Collection of the page. One of: ${slugs.join(', ')}.` +
        (templatesSlug ? ` "${templatesSlug}" holds templates (layouts for every document of a collection).` : ''),
    )
  // With one builder collection the argument may be left out. The default fills it in before the
  // toolkit's scope check reads it.
  const collectionArg = slugs.length === 1 ? collectionEnum.default(slugs[0]!) : collectionEnum
  /**
   * True when the collection's layouts render without a current document (normal pages): there,
   * bindings and visibility outside list and repeat items do nothing. Templates and saved sections
   * (which may go into templates) are left out.
   */
  const rendersWithoutDocument = (req: PayloadRequest, collection: string) =>
    collection !== templatesSlug && collection !== savedSectionsConfigOf(req.payload)?.slug
  const idArg = z.string().min(1).describe('Document id (from findDocument or searchContent).')
  const localeArg = z
    .string()
    .optional()
    .describe('Localized sites: the locale to read or write, e.g. "de". Default: the default locale. getLayout also takes "all" (every locale\'s values, as stored).')

  /** The AI actor shown in the editor: the API key's name when it has one. */
  const aiActor = async (req: PayloadRequest): Promise<LiveActor> => {
    const user = req.user as (Record<string, unknown> & { _mcpKey?: { keyId?: unknown }; _strategy?: unknown }) | null
    const base = actorFromUser(user)
    const keyId = user?._mcpKey?.keyId
    const fallback = `AI agent (${userLabel(user)})`
    if (keyId === undefined || user?._strategy === 'mcp-toolkit-oauth') return { type: 'ai', id: base.id, label: fallback }
    const cacheKey = String(keyId)
    let cached = keyNames.get(cacheKey)
    if (!cached || Date.now() - cached.at > 5 * 60_000) {
      let name: string | null = null
      try {
        const key = await req.payload.findByID({ collection: apiKeyCollection as never, id: keyId as string, depth: 0, overrideAccess: true })
        const value = (key as unknown as { name?: unknown }).name
        name = typeof value === 'string' && value ? value : null
      } catch {
        name = null
      }
      cached = { name, at: Date.now() }
      keyNames.set(cacheKey, cached)
    }
    return { type: 'ai', id: base.id, label: cached.name ?? fallback }
  }

  /** Commits operations to the document's live session as the AI collaborator. */
  const apply = async (
    req: PayloadRequest,
    collection: string,
    id: string,
    ops: unknown[] | ((layout: Layout) => Operation[] | string),
  ): Promise<CommitResult> => {
    const blocks = blocksOf(req)
    const runtime = liveRuntimeOf(req.payload)
    const drafts = collectionConfig(req, collection)?.versions?.drafts
    if (!(await runtime.canUpdate(req, collection, id))) {
      return { ok: false, status: 403, error: 'Not allowed to edit this document (or it does not exist).', seq: 0 }
    }
    const target = {
      collection,
      id,
      field: fieldOf(collection),
      drafts: Boolean(drafts),
      autosave: typeof drafts === 'object' && Boolean(drafts.autosave),
      // The collection's own Payload blocks field keeps its codec (live/storage.ts).
      codec: codecOf(builderConfigOf(req.payload)?.collections[collection]),
    }
    // A Payload blocks field: only users who may read all of it and update it use the session.
    // The session holds the document as a draft: only users who may read it so change it.
    const stale = await liveReadProblem(req, target).catch(() => DRAFT_NOT_READABLE_MESSAGE)
    if (stale) return { ok: false, status: 403, error: stale, seq: 0 }
    const denied = await blocksAccessProblem(req, target, { write: true, layouts: [runtime.sessions.peek(collection, id)?.layout] })
    if (denied) return { ok: false, status: 403, error: denied, seq: 0 }
    const result = await runtime.sessions.commit({
      target,
      store: req.payload as unknown as LiveDocStore,
      user: req.user,
      actor: await aiActor(req),
      ops,
      blocks,
      localization: localizationOf(req, collection),
      contentOnly: !(await canEditDesign(req)),
      // As for people's edits, inside the commit: the user may still read the draft; field access
      // of block props; a Payload blocks field: and no value the user may not read, in any state.
      access: withLiveReadCheck(
        req,
        target,
        withBlocksReadCheck(
          req,
          target,
          propAccessCheck(req, {
            blocks,
            registry: fieldRegistryOf(req.payload),
            collection,
            id,
            field: fieldOf(collection),
            localization: localizationOf(req, collection),
          }),
        ),
      ),
    })
    return result
  }

  /**
   * The warnings of a commit for the blocks it touched (publish-only problems, unknown keys, and
   * bindings or visibility that do nothing on a normal page), plus how many other blocks have
   * warnings. Required props that a binding fills are left out, as in validateLayout.
   */
  const touchedWarnings = (req: PayloadRequest, collection: string, result: Extract<CommitResult, { ok: true }>) => {
    const touched = touchedIds(result.ops)
    const all = [
      ...withoutBoundRequired(result.warnings, result.layout),
      ...(rendersWithoutDocument(req, collection) ? contextOnlyWarnings(result.layout) : []),
    ]
    const own = all.filter((warning) => warning.blockId !== undefined && touched.has(warning.blockId))
    const elsewhere = all.length - own.length
    return {
      ...(own.length > 0 ? { warnings: own.slice(0, 30) } : {}),
      ...(elsewhere > 0 ? { otherWarnings: `${elsewhere} warning${elsewhere === 1 ? '' : 's'} on blocks this call did not change (validateLayout lists them).` } : {}),
    }
  }

  /** The app's sections, then the saved sections the request's user can read (when turned on). */
  const allSections = async (req: PayloadRequest): Promise<SectionDefinition[]> => {
    const saved = savedSectionsConfigOf(req.payload)
    return saved ? [...sections, ...(await loadSavedSections(req, saved.slug))] : sections
  }

  /**
   * The layout people see now: the open live session's, else the saved draft's. Stored form (every
   * locale): the draft read gives one locale's view, so a localized layout comes from the database.
   */
  const currentLayout = async (req: PayloadRequest, collection: string, doc: Record<string, unknown>) => {
    const codec = codecOf(builderConfigOf(req.payload)?.collections[collection])
    const open = liveRuntimeOf(req.payload).sessions.peek(collection, String(doc.id))
    // The session holds the document as a draft: a user who may read only other versions gets nothing from it.
    if (open) {
      const target = { collection, id: doc.id as string | number, field: fieldOf(collection), drafts: hasDrafts(req, collection) }
      const stale = await liveReadProblem(req, target).catch(() => DRAFT_NOT_READABLE_MESSAGE)
      if (stale) throw new Error(stale)
    }
    // A Payload blocks field: the session holds every value, also ones this user may not read.
    if (codec.kind === 'payload-blocks') {
      const target = { collection, id: doc.id as string | number, field: fieldOf(collection), drafts: hasDrafts(req, collection), codec }
      const unreadable = await blocksAccessProblem(req, target, { write: false, layouts: [open?.layout] })
      if (unreadable) throw new Error(unreadable)
    }
    if (open) return { layout: open.layout, seq: open.seq }
    if (codec.kind === 'payload-blocks') return { layout: codec.decode(doc[fieldOf(collection)]) }
    const config = collectionConfig(req, collection)
    const stored = localizationOf(req, collection) && config && doc.id !== undefined ? await storedLayout(req, config, doc.id as string | number, fieldOf(collection)) : null
    return { layout: stored ?? normalizeLayout(doc[fieldOf(collection)]) }
  }

  /** The site's absolute origin, for links. */
  const siteOf = (req: PayloadRequest) =>
    (options.siteUrl || req.payload.config.serverURL || process.env.NEXT_PUBLIC_SERVER_URL || (req.url ? new URL(req.url).origin : '')).replace(/\/$/, '')

  return {
    options,
    templateTargets,
    templatesSlug,
    listable,
    blocksOf,
    blocksFor,
    collections,
    formsSlug,
    sections,
    fieldOf,
    collectionArg,
    rendersWithoutDocument,
    idArg,
    localeArg,
    apply,
    touchedWarnings,
    allSections,
    currentLayout,
    siteOf,
  }
}
