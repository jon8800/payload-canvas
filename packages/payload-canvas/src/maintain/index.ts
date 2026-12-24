// Maintenance over the stored layouts of every builder collection. Server only.
//
// - `upgradeStoredLayouts` runs every block definition's `upgrade` on every stored layout, so
//   published pages and old versions get the current shape without a save in the builder.
// - `recompileStoredCss` compiles the stored `<field>Css` of every layout again, for example after
//   a database change renamed classes, or after a change to the CSS entry.
//
// Both write through the database adapter (`updateOne`, `updateVersion`), as `migrateBlocksField`
// does: only the changed fields of the changed rows, with `updatedAt: null` (every Payload adapter
// reads it as "keep"). So no hooks run, no versions are made, `_status` and `updatedAt` stay, and
// a published page stays published.

import type { CollectionSlug, Payload } from 'payload'

import { upgradeLayout } from '../core/blocks'
import { isPlainObject, normalizeLayout } from '../core/tree'
import type { Block, BlockDefinition, Layout } from '../core/types'
import { builderConfigOf } from '../live/document'
import { cssFieldName } from '../core/blocks'
import { siteCssConfigOf } from '../plugin/siteCss'
import { compileLayoutCss, isGeneratedCss, layoutCssContext, layoutCssKey, type GeneratedCss, type LayoutCssContext } from '../plugin/hook'
import { backfillReferences, type BackfillResult } from '../plugin/references'
import { savedSectionsConfigOf } from '../plugin/sections'

type Id = string | number

export type StoredLayoutsOptions = {
  /** Only report, write nothing. Default `true`: pass `dryRun: false` to write. */
  dryRun?: boolean
  /** Only these builder collections. Default: every builder collection. */
  collections?: string[]
  /**
   * Which versions to read besides the documents: `'all'` (drafts and history), `'latest'` (the
   * newest version of each document, which is its draft when it has one) or `'none'`.
   * Default `'all'` for `upgradeStoredLayouts`, `'latest'` for `recompileStoredCss`: a restore
   * compiles the CSS again, so older versions do not need it.
   */
  versions?: 'all' | 'latest' | 'none'
  /** Progress lines. Default: none. */
  log?: (line: string) => void
}

export type UpgradeStoredLayoutsOptions = StoredLayoutsOptions & {
  /** Block definitions. Default: the blocks of the `websiteBuilder` plugin. */
  blocks?: BlockDefinition[]
}

export type RecompileStoredCssOptions = StoredLayoutsOptions & {
  /**
   * Compile every layout, also when its stored hash is current, and write the ones whose CSS text
   * changed. For a change the hash does not see, for example a new Tailwind version. Default false.
   */
  force?: boolean
}

/** Counts for the documents or the versions of one collection. */
export type StoredLayoutCounts = {
  /** Read from the database. */
  found: number
  /** Changed (or, in a dry run, would change). */
  changed: number
  /** The write failed. See `errors`. */
  failed: number
}

export type StoredLayoutChange = {
  id: Id
  /** The version's id. Left out for the document itself. */
  version?: Id
  /** `upgradeStoredLayouts`: the block types whose stored data changed. */
  blocks?: string[]
  /** The generated CSS changed (or would change). */
  css?: boolean
}

export type StoredLayoutsCollection = {
  collection: string
  /** The stored field: the layout field, or `blocks` for saved sections. */
  field: string
  documents: StoredLayoutCounts
  versions: StoredLayoutCounts
  /** Why the collection or its versions were left out. */
  skipped?: string
  changes: StoredLayoutChange[]
}

export type StoredLayoutsReport = {
  task: 'upgrade' | 'css'
  dryRun: boolean
  collections: StoredLayoutsCollection[]
  errors: Array<{ collection: string; id: Id; version?: Id; message: string }>
  /**
   * The "Used in" records (`backfillReferences`) of the changed collections, refreshed after a
   * real upgrade, because the adapter writes skip the hook that keeps them. Empty otherwise.
   */
  references: BackfillResult[]
}

/** Where one builder collection stores its layouts. */
type StoredTarget = {
  slug: string
  /** The stored field. */
  field: string
  /** The generated CSS field, or null (saved sections store none). */
  cssField: string | null
  /** The stored value is a list of blocks (saved sections), not a layout. */
  list: boolean
  /** The collection has versions. */
  versions: boolean
  /** The versions include drafts. Only then do versions have the `latest` field. */
  drafts: boolean
}

const PAGE_SIZE = 100
/** See migrate/index.ts: `null` asks every adapter to keep the stored `updatedAt`. */
const KEEP_UPDATED_AT = { updatedAt: null }

type CollectionConfigView = { flattenedFields: Array<{ name: string; type: string; virtual?: unknown }>; versions?: unknown }

function collectionConfig(payload: Payload, slug: string): CollectionConfigView | null {
  const entry = (payload.collections as unknown as Record<string, { config: CollectionConfigView } | undefined>)[slug]
  return entry?.config ?? null
}

/** The builder collections and where each stores its layouts; the others with the reason. */
function storedTargets(payload: Payload, only: readonly string[] | undefined): { targets: StoredTarget[]; skipped: StoredLayoutsCollection[] } {
  const builder = builderConfigOf(payload)
  if (!builder) throw new Error('[payload-canvas] The websiteBuilder plugin is not in this Payload config.')
  const sections = savedSectionsConfigOf(payload)?.slug ?? null
  const targets: StoredTarget[] = []
  const skipped: StoredLayoutsCollection[] = []
  const unknown = (only ?? []).filter((slug) => !builder.collections[slug])
  if (unknown.length > 0) {
    throw new Error(`[payload-canvas] Not a builder collection: ${unknown.join(', ')}. Builder collections: ${Object.keys(builder.collections).join(', ')}.`)
  }
  for (const [slug, collection] of Object.entries(builder.collections)) {
    if (only && !only.includes(slug)) continue
    const config = collectionConfig(payload, slug)
    if (!config) continue
    const versions = Boolean(config.versions)
    const drafts = Boolean((config.versions as { drafts?: unknown } | undefined)?.drafts)
    if (collection.payloadBlocks) {
      skipped.push({
        ...emptyReport(slug, collection.field),
        skipped: 'a Payload blocks field: the builder upgrades its blocks when it reads them, and it stores no CSS',
      })
      continue
    }
    if (slug === sections) {
      targets.push({ slug, field: 'blocks', cssField: null, list: true, versions, drafts })
      continue
    }
    const stored = (name: string) => config.flattenedFields.some((f) => f.name === name && f.type === 'json' && !f.virtual)
    if (!stored(collection.field)) {
      skipped.push({ ...emptyReport(slug, collection.field), skipped: 'the layout field stores nothing (virtual)' })
      continue
    }
    const cssField = cssFieldName(collection.field)
    targets.push({ slug, field: collection.field, cssField: stored(cssField) ? cssField : null, list: false, versions, drafts })
  }
  return { targets, skipped }
}

function emptyReport(collection: string, field: string): StoredLayoutsCollection {
  return { collection, field, documents: { found: 0, changed: 0, failed: 0 }, versions: { found: 0, changed: 0, failed: 0 }, changes: [] }
}

/** The stored value as a layout, or null when there is none. */
function readStored(target: StoredTarget, value: unknown): Layout | null {
  if (target.list) return Array.isArray(value) ? normalizeLayout({ version: 1, blocks: value }) : null
  return isPlainObject(value) ? normalizeLayout(value) : null
}

/** A layout as the field stores it. */
function toStored(target: StoredTarget, layout: Layout): unknown {
  return target.list ? layout.blocks : layout
}

/** What to write for one row: the changed fields, and what the report says about them. */
type RowChange = { data: Record<string, unknown>; blocks?: string[]; css?: boolean }

/** One task over every row: returns the change of one stored value, or null when nothing changes. */
type RowTask = (target: StoredTarget, row: Record<string, unknown>, issue: (message: string) => void) => Promise<RowChange | null>

/** Every row of a paginated adapter query, page by page. */
async function* paged<T>(load: (page: number) => Promise<{ docs: T[]; hasNextPage?: boolean }>): AsyncGenerator<T> {
  for (let page = 1; ; page++) {
    const result = await load(page)
    yield* result.docs
    if (!result.hasNextPage) return
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Runs one task over the documents and versions of every target, and writes the changes. */
async function runOverStoredLayouts(
  payload: Payload,
  task: StoredLayoutsReport['task'],
  options: StoredLayoutsOptions,
  defaultVersions: NonNullable<StoredLayoutsOptions['versions']>,
  run: RowTask,
): Promise<StoredLayoutsReport> {
  const dryRun = options.dryRun ?? true
  const log = options.log ?? (() => {})
  const versionsMode = options.versions ?? defaultVersions
  const { targets, skipped } = storedTargets(payload, options.collections)
  const report: StoredLayoutsReport = { task, dryRun, collections: [...skipped], errors: [], references: [] }

  for (const target of targets) {
    const part = emptyReport(target.slug, target.field)
    report.collections.push(part)
    const collection = target.slug as CollectionSlug

    // The documents: the published (or only) state of each page.
    for await (const row of paged((page) => payload.db.find({ collection, limit: PAGE_SIZE, page, pagination: true, sort: 'id' }))) {
      const doc = row as Record<string, unknown>
      const id = doc.id as Id
      part.documents.found++
      const issue = (message: string) => report.errors.push({ collection: target.slug, id, message })
      const change = await run(target, doc, issue)
      if (!change) continue
      try {
        if (!dryRun) await payload.db.updateOne({ collection, id, data: { ...change.data, ...KEEP_UPDATED_AT }, returning: false })
        part.documents.changed++
        part.changes.push({ id, ...(change.blocks ? { blocks: change.blocks } : {}), ...(change.css ? { css: true } : {}) })
        log(`${dryRun ? 'Would change' : 'Changed'} ${target.slug} ${id}`)
      } catch (error) {
        part.documents.failed++
        issue(messageOf(error))
      }
    }

    if (!target.versions || versionsMode === 'none') continue
    // Without drafts the newest version holds the same layout as the document, which ran above.
    if (versionsMode === 'latest' && !target.drafts) continue
    // A partial `version` write would replace the whole stored version on MongoDB.
    if (payload.db.name === 'mongoose') {
      part.skipped = 'versions: not supported on MongoDB yet'
      continue
    }
    const where = versionsMode === 'latest' ? { latest: { equals: true } } : undefined
    for await (const row of paged((page) => payload.db.findVersions({ collection, where, limit: PAGE_SIZE, page, pagination: true, sort: 'id' }))) {
      const record = row as { id: Id; parent?: unknown; version?: Record<string, unknown> }
      const id = (record.parent && typeof record.parent === 'object' ? (record.parent as { id: Id }).id : record.parent) as Id
      part.versions.found++
      const issue = (message: string) => report.errors.push({ collection: target.slug, id, version: record.id, message })
      const change = await run(target, record.version ?? {}, issue)
      if (!change) continue
      try {
        if (!dryRun) {
          await payload.db.updateVersion({
            collection,
            id: record.id,
            // Payload's type says `updatedAt: string`, but every adapter reads `null` as "keep".
            versionData: { version: change.data, ...KEEP_UPDATED_AT } as never,
            returning: false,
          })
        }
        part.versions.changed++
        part.changes.push({ id, version: record.id, ...(change.blocks ? { blocks: change.blocks } : {}), ...(change.css ? { css: true } : {}) })
      } catch (error) {
        part.versions.failed++
        issue(messageOf(error))
      }
    }
  }
  return report
}

/** The CSS of one run: one context, one compile per hash. */
function cssRun(payload: Payload, blocks: readonly BlockDefinition[]) {
  const css = siteCssConfigOf(payload)?.css ?? null
  let context: Promise<LayoutCssContext> | null = null
  const compiled = new Map<string, Promise<GeneratedCss>>()
  return {
    /** The layout's CSS when the stored CSS is out of date (or, with `force`, differs), else null. Throws when Tailwind fails. */
    async next(layout: Layout, stored: unknown, force = false): Promise<GeneratedCss | null> {
      if (!css) return null
      context ??= layoutCssContext(payload, css)
      const ready = await context
      const key = layoutCssKey(ready, layout, blocks)
      const current = isGeneratedCss(stored) ? stored : null
      if (!force && current?.hash === key.hash) return null
      let job = compiled.get(key.hash)
      if (!job) {
        job = compileLayoutCss(ready, key)
        // A failed compile is tried again for the next layout, not cached.
        job.catch(() => compiled.delete(key.hash))
        compiled.set(key.hash, job)
      }
      const next = await job
      return current && current.hash === next.hash && current.css === next.css ? null : next
    },
  }
}

/** A block without its slots, as text. */
const ownData = (block: Block) => JSON.stringify({ ...block, slots: undefined })

/** The types of the blocks whose own data differs (slots compared one level down). */
function changedTypes(before: readonly Block[], after: readonly Block[], out = new Set<string>()): Set<string> {
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i]
    const b = after[i]
    if (!a || !b || a.id !== b.id) {
      if (b) out.add(b.type)
      continue
    }
    if (ownData(a) !== ownData(b)) out.add(b.type)
    const names = new Set([...Object.keys(a.slots ?? {}), ...Object.keys(b.slots ?? {})])
    for (const name of names) changedTypes(a.slots?.[name] ?? [], b.slots?.[name] ?? [], out)
  }
  return out
}

/**
 * Runs every block definition's `upgrade` on every stored layout of every builder collection: the
 * documents (published pages), and their drafts and older versions. The builder runs `upgrade`
 * only when it opens a layout, so without this a published page keeps its old shape until someone
 * publishes it again.
 *
 * Writes only the rows that change, and only the layout field and its CSS (compiled again when the
 * upgrade changed the classes), through the database adapter. No hooks run, no versions are made,
 * `_status` and `updatedAt` stay. After a real run it refreshes the "Used in" records of the
 * changed collections. Dry run by default; safe to run again. Saved sections are included (their
 * `blocks`); collections that edit a Payload `blocks` field are left out.
 *
 * Close every builder tab first: an open builder keeps its own copy of the layout. Then clear the
 * site's cache (the writes skip the hooks that do it).
 */
export async function upgradeStoredLayouts(payload: Payload, options: UpgradeStoredLayoutsOptions = {}): Promise<StoredLayoutsReport> {
  const blocks = options.blocks ?? builderConfigOf(payload)?.blocks ?? siteCssConfigOf(payload)?.blocks
  if (!blocks) throw new Error('[upgradeStoredLayouts] No block definitions. Pass `blocks`, or add the websiteBuilder plugin.')
  const css = cssRun(payload, blocks)
  const report = await runOverStoredLayouts(payload, 'upgrade', options, 'all', async (target, row, issue) => {
    const layout = readStored(target, row[target.field])
    if (!layout) return null
    const upgraded = upgradeLayout(layout, blocks)
    if (upgraded === layout) return null
    const data: Record<string, unknown> = { [target.field]: toStored(target, upgraded) }
    if (target.cssField) {
      try {
        const next = await css.next(upgraded, row[target.cssField])
        if (next) data[target.cssField] = next
      } catch (error) {
        // As the save hook: the layout is written, the previous CSS stays.
        issue(`CSS not compiled, the previous CSS stays: ${messageOf(error)}`)
      }
    }
    return { data, blocks: [...changedTypes(layout.blocks, upgraded.blocks)].toSorted(), ...(target.cssField && data[target.cssField] ? { css: true } : {}) }
  })
  const changed = report.collections.filter((c) => c.documents.changed + c.versions.changed > 0).map((c) => c.collection)
  if (!report.dryRun && changed.length > 0) report.references = await backfillReferences(payload, { collections: changed })
  return report
}

/**
 * Compiles the generated CSS (`<field>Css`) of every stored layout again, where it is out of date:
 * its hash no longer matches the layout's classes, the CSS entry or the theme's variable names.
 * For example after a database change renamed classes in stored layouts. With `force`, every
 * layout is compiled, and the ones whose CSS text changed are written.
 *
 * Writes only the CSS field of the rows that change, through the database adapter (no hooks, no
 * versions, `updatedAt` stays). Reads the documents and the latest version of each by default.
 * Dry run by default; safe to run again.
 */
export async function recompileStoredCss(payload: Payload, options: RecompileStoredCssOptions = {}): Promise<StoredLayoutsReport> {
  const blocks = builderConfigOf(payload)?.blocks ?? siteCssConfigOf(payload)?.blocks
  if (!blocks) throw new Error('[recompileStoredCss] No block definitions: add the websiteBuilder plugin.')
  const css = cssRun(payload, blocks)
  return runOverStoredLayouts(payload, 'css', options, 'latest', async (target, row, issue) => {
    if (!target.cssField) return null
    const layout = readStored(target, row[target.field])
    if (!layout) return null
    try {
      const next = await css.next(layout, row[target.cssField], options.force)
      return next ? { data: { [target.cssField]: next }, css: true } : null
    } catch (error) {
      issue(`CSS not compiled: ${messageOf(error)}`)
      return null
    }
  })
}

/** The report as readable text, for a script's output. */
export function formatStoredLayoutsReport(report: StoredLayoutsReport): string {
  const lines: string[] = []
  const verb = report.dryRun ? 'to change' : 'changed'
  lines.push(`${report.task === 'upgrade' ? 'Upgrade stored layouts' : 'Recompile stored CSS'}${report.dryRun ? ' (dry run: nothing written)' : ''}`)
  for (const c of report.collections) {
    const counts = (n: StoredLayoutCounts) => `${n.found} found, ${n.changed} ${verb}${n.failed ? `, ${n.failed} failed` : ''}`
    if (c.skipped && c.documents.found === 0) {
      lines.push(`${c.collection}: left out (${c.skipped})`)
      continue
    }
    lines.push(`${c.collection}.${c.field}: documents ${counts(c.documents)}; versions ${counts(c.versions)}${c.skipped ? ` (${c.skipped})` : ''}`)
    const types = new Map<string, number>()
    for (const change of c.changes) for (const type of change.blocks ?? []) types.set(type, (types.get(type) ?? 0) + 1)
    if (types.size > 0) lines.push(`  Block types: ${[...types].map(([type, n]) => `${type} (${n})`).join(', ')}`)
    const docs = c.changes.filter((change) => change.version === undefined)
    if (docs.length > 0) lines.push(`  Documents: ${docs.map((change) => `${change.id}${change.css ? ' (CSS)' : ''}`).join(', ')}`)
  }
  for (const e of report.errors) lines.push(`Error ${e.collection} ${e.version !== undefined ? `${e.id} version ${e.version}` : e.id}: ${e.message}`)
  for (const r of report.references) {
    lines.push(`"Used in" records of ${r.collection}: ${r.updated} of ${r.checked} documents and ${r.draftsUpdated} of ${r.draftsChecked} drafts updated`)
  }
  if (report.dryRun) lines.push('Nothing was written. Run again with the word "write" (or `dryRun: false`) to write.')
  else if (report.collections.some((c) => c.documents.changed + c.versions.changed > 0)) {
    lines.push("The writes skip Payload's hooks: clear the site's cache (save any document, or restart the server).")
  }
  return lines.join('\n')
}
