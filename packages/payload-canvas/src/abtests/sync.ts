// Keeps the tests collection in step with the pages: which tests there are, and what visitors get
// now. Runs in the save's transaction, after the layout hook.

import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, CollectionBeforeChangeHook, CollectionConfig, Payload, PayloadRequest } from 'payload'
import { revalidatePath } from 'next/cache'

import { isPlainObject } from '../core/tree'
import type { Block, Layout } from '../core/types'
import { createId } from '../core/ids'
import { clearAgainAfterResponse } from '../plugin/clearAgain'
import type { AbCollector } from './collect'
import type { AbTestsServerConfig } from './config'
import { AB_TEST_BLOCK, abTestKey, abTestsOf, findAbTests, type AbTestInfo } from './shared'
import { toStoredTest, type StoredAbTest } from './store'

type Doc = Record<string, unknown>

const layoutOf = (value: unknown): Pick<Layout, 'blocks'> | null => (isPlainObject(value) && Array.isArray(value.blocks) ? { blocks: value.blocks as Block[] } : null)
const testsIn = (doc: Doc | undefined, field: string): AbTestInfo[] => abTestsOf(layoutOf(doc?.[field]))

/** What to write for one page. Pure. `live`: the layout visitors get, null when only the draft changed. */
export type AbSyncPlan = {
  create: Array<Partial<StoredAbTest> & { key: string }>
  update: Array<{ id: string | number; data: Partial<StoredAbTest> }>
  remove: Array<string | number>
}

type PageRef = { collection: string; id: string; title: string }

/**
 * `draft`: the tests in the saved layout. `live`: the tests visitors get now; `undefined` when this
 * save did not change that. A running test that leaves the live page is finished; its numbers stay.
 * A test that never ran and is gone leaves nothing.
 */
export function planAbSync(args: { page: PageRef; draft: readonly AbTestInfo[]; live: readonly AbTestInfo[] | undefined; stored: readonly StoredAbTest[]; now: string }): AbSyncPlan {
  const { page, draft, live, stored, now } = args
  const plan: AbSyncPlan = { create: [], update: [], remove: [] }
  const byKey = new Map(stored.map((test) => [test.key, test]))
  const shown = new Map([...draft, ...(live ?? [])].map((test) => [test.key, test]))
  const liveByKey = new Map((live ?? []).map((test) => [test.key, test]))
  for (const test of shown.values()) {
    const known = byKey.get(test.key)
    const now_ = liveByKey.get(test.key)
    const names = { name: test.name, blockId: test.blockId, pageTitle: page.title }
    // A draft save changes only names. Versions and goal follow the published page: the counts belong to it.
    const facts = live === undefined && known && known.status !== 'draft' ? {} : { goal: test.goal, versions: test.versions }
    const state = live === undefined ? {} : statusChange(known, now_, now)
    if (!known) {
      plan.create.push({ key: test.key, pageCollection: page.collection, pageId: page.id, status: 'draft', ...names, ...facts, ...state })
      continue
    }
    const data = changed(known, { ...names, ...facts, ...state })
    if (data) plan.update.push({ id: known.id, data })
  }
  for (const test of stored) {
    if (shown.has(test.key)) continue
    if (test.status === 'draft' && !test.startedAt) plan.remove.push(test.id)
    else if (live !== undefined && test.status === 'running') plan.update.push({ id: test.id, data: { status: 'finished', endedAt: now } })
  }
  return plan
}

function statusChange(known: StoredAbTest | undefined, live: AbTestInfo | undefined, now: string): Partial<StoredAbTest> {
  // One version left to show: nothing to compare.
  const status = live && live.status === 'running' && live.versions.length < 2 ? 'draft' : live?.status
  if (status === 'running') return known?.status === 'running' ? {} : { status, startedAt: known?.startedAt ?? now, endedAt: null }
  if (known?.status === 'running' || (status === 'finished' && known?.status !== 'finished')) {
    return known?.startedAt ? { status: 'finished', endedAt: known.endedAt ?? now } : {}
  }
  return {}
}

function changed(known: StoredAbTest, next: Partial<StoredAbTest>): Partial<StoredAbTest> | null {
  const entries = Object.entries(next).filter(([key, value]) => JSON.stringify(known[key as keyof StoredAbTest]) !== JSON.stringify(value))
  return entries.length > 0 ? (Object.fromEntries(entries) as Partial<StoredAbTest>) : null
}

/** Tests that need the goals file on every page: their goal may be reached on another page. */
export const GOALS_ON_OTHER_PAGES = ['visit', 'event']

/** True while a running test counts visits to a page or custom goals. */
export async function needsGoalsScript(payload: Payload, config: AbTestsServerConfig): Promise<boolean> {
  const { totalDocs } = await payload.db.count({ collection: config.slug as never, where: { and: [{ status: { equals: 'running' } }, { goal: { in: GOALS_ON_OTHER_PAGES } }] } })
  return totalDocs > 0
}

const usesGoalsScript = (test: Partial<StoredAbTest>) => test.status === 'running' && GOALS_ON_OTHER_PAGES.includes(test.goal ?? '')

export type AbSyncOptions = { config: AbTestsServerConfig; collection: string; field: string; collector: AbCollector }

/** The page's title: its `useAsTitle` field, else its title, name or slug. */
function titleOf(doc: Doc, useAsTitle: string | undefined): string {
  const value = [useAsTitle, 'title', 'name', 'slug'].map((key) => (key && key !== 'id' ? doc[key] : undefined)).find((v) => typeof v === 'string' && v.trim() !== '')
  return typeof value === 'string' ? value : `#${String(doc.id)}`
}

/** The published document still shows its old layout: this save only made a draft next to it. */
async function publishedStays(req: PayloadRequest, collection: string, id: string | number): Promise<boolean> {
  const doc = (await req.payload.db.findOne({ collection: collection as never, where: { id: { equals: id } }, req } as never)) as Doc | null
  return doc?._status === 'published'
}

async function write(req: PayloadRequest, options: AbSyncOptions, plan: AbSyncPlan, stored: readonly StoredAbTest[]): Promise<void> {
  const { config, collector } = options
  const common = { collection: config.slug as never, depth: 0, overrideAccess: true, req }
  for (const id of plan.remove) await req.payload.delete({ ...common, id })
  for (const { id, data } of plan.update) await req.payload.update({ ...common, id, data: data as never })
  for (const data of plan.create) await req.payload.create({ ...common, data: data as never })
  if (plan.create.length + plan.update.length + plan.remove.length > 0) collector.forget()
  const before = new Map(stored.map((test) => [test.id, test]))
  const turnedOn = plan.create.some(usesGoalsScript) || plan.update.some(({ id, data }) => usesGoalsScript({ ...before.get(id), ...data }) && !usesGoalsScript(before.get(id) ?? {}))
  if (turnedOn) clearEveryPage(req)
}

const clearPages = () => revalidatePath('/', 'layout')

/**
 * The first test with such a goal: every page needs the goals file, so every static page is built
 * again on its next visit. When the last one ends the pages keep the small file until they change.
 */
function clearEveryPage(req: PayloadRequest): void {
  if (req.context?.disableRevalidate) return
  try {
    clearPages()
    clearAgainAfterResponse(clearPages)
  } catch {
    // Not in a Next request (a script or a job): the site's own cache rules apply.
  }
}

async function storedFor(req: PayloadRequest, options: AbSyncOptions, id: string | number): Promise<StoredAbTest[]> {
  const { docs } = await req.payload.find({
    collection: options.config.slug as never,
    where: { and: [{ pageCollection: { equals: options.collection } }, { pageId: { equals: String(id) } }] },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  return (docs as unknown as Doc[]).flatMap((doc) => toStoredTest(doc) ?? [])
}

/** The hooks for one builder collection (JSON layouts). They cost nothing on pages without a test. */
export function abSyncHooks(options: AbSyncOptions): { beforeChange: CollectionBeforeChangeHook; afterChange: CollectionAfterChangeHook; afterDelete: CollectionAfterDeleteHook } {
  const { field, collection } = options
  return {
    // A copied page has the block ids of the first one: its tests get numbers of their own. A copy of
    // a test that runs now does not start by itself.
    beforeChange: async ({ data, operation, req }) => {
      const layout = operation === 'create' ? layoutOf(data[field]) : null
      const tests = layout ? findAbTests(layout.blocks) : []
      if (!layout || tests.length === 0) return data
      const { docs } = await req.payload.find({
        collection: options.config.slug as never,
        where: { key: { in: tests.map(abTestKey) } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
        req,
      })
      const taken = new Map((docs as unknown as Doc[]).map((doc) => [doc.key, doc.status]))
      const copied = new Map(tests.filter((test) => taken.has(abTestKey(test))).map((test) => [test.id, taken.get(abTestKey(test))]))
      if (copied.size === 0) return data
      const visit = (list: Block[]): Block[] =>
        list.map((block) => ({
          ...block,
          ...(block.type === AB_TEST_BLOCK && copied.has(block.id) ? { props: { ...block.props, ...(copied.get(block.id) === 'running' ? { status: 'draft' } : {}), key: `${block.id}-${createId().replace(/^b_/, '')}` } } : {}),
          ...(block.slots ? { slots: Object.fromEntries(Object.entries(block.slots).map(([name, children]) => [name, visit(children)])) } : {}),
        }))
      return { ...data, [field]: { ...(data[field] as Doc), blocks: visit(layout.blocks) } }
    },

    afterChange: async ({ collection: config, doc, previousDoc, req }) => {
      const draft = testsIn(doc as Doc, field)
      const drafts = Boolean(config.versions?.drafts)
      const published = !drafts || doc._status === 'published'
      const had = testsIn(previousDoc as Doc | undefined, field).length > 0
      // A draft without tests, before and after: nothing to do. A publish looks, because the draft
      // before it may have lost a test that still runs on the site.
      if (draft.length === 0 && !had && !(published && drafts)) return doc
      const stored = await storedFor(req, options, doc.id as string | number)
      if (draft.length === 0 && stored.length === 0) return doc
      let live: AbTestInfo[] | undefined
      if (published) live = draft
      else if (stored.some((test) => test.status === 'running') && !(await publishedStays(req, collection, doc.id as string | number))) live = []
      const plan = planAbSync({
        page: { collection, id: String(doc.id), title: titleOf(doc as Doc, config.admin?.useAsTitle) },
        draft,
        live,
        stored,
        now: new Date().toISOString(),
      })
      await write(req, options, plan, stored)
      return doc
    },

    afterDelete: async ({ doc, req }) => {
      const stored = await storedFor(req, options, doc.id as string | number)
      if (stored.length === 0) return
      await write(req, options, planAbSync({ page: { collection, id: String(doc.id), title: '' }, draft: [], live: [], stored, now: new Date().toISOString() }), stored)
    },
  }
}

/** The collection with the sync hooks, after its own. */
export function withAbSync(collection: CollectionConfig, options: AbSyncOptions): CollectionConfig {
  const hooks = abSyncHooks(options)
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeChange: [...(collection.hooks?.beforeChange ?? []), hooks.beforeChange],
      afterChange: [...(collection.hooks?.afterChange ?? []), hooks.afterChange],
      afterDelete: [...(collection.hooks?.afterDelete ?? []), hooks.afterDelete],
    },
  }
}
