// The endpoints of the A/B tests. `POST {api}/builder/ab` counts (public, ./collect.ts). The others
// serve the editor and need a signed-in user.

import { createHash } from 'node:crypto'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'

import { canEditDesign } from '../live/contentMode'
import { liveRuntimeOf } from '../live/runtime'
import { designAccess, isAdminUser } from '../plugin/access'
import type { AbCollector } from './collect'
import { AB_GOALS_SCRIPT } from './scripts'
import { AB_COLLECTOR_KEY, AB_PATH } from './shared'
import { countsKey, deleteCounts, findAbTest, loadResults, type StoredAbTest } from './store'
import type { AbResults } from './stats'

export type AbResultsResponse =
  | { ok: true; test: Pick<StoredAbTest, 'key' | 'status' | 'startedAt' | 'endedAt' | 'resetAt' | 'goal'> | null; results: AbResults | null }
  | { ok: false; error: string }

/** Changes with the script, so browsers may keep the file for a year. */
export const AB_GOALS_VERSION = createHash('sha256').update(AB_GOALS_SCRIPT).digest('hex').slice(0, 8)

const NO_STORE = { 'Cache-Control': 'no-store' }
const json = (body: AbResultsResponse, status = 200) => Response.json(body, { status, headers: NO_STORE })

/** The collector the plugin stored on the Payload config, or null with `abTests: false`. */
export function abCollectorOf(payload: { config: { custom?: Record<string, unknown> } }): AbCollector | null {
  const value = payload.config.custom?.[AB_COLLECTOR_KEY] as AbCollector | undefined
  return typeof value?.collect === 'function' ? value : null
}

const mayRead = (req: PayloadRequest) => isAdminUser({ req }) || designAccess({ req })

/** The numbers as they are now: this server's waiting counts go to the database first. */
export async function currentResults(req: PayloadRequest, collector: AbCollector, key: string): Promise<{ test: StoredAbTest; results: AbResults } | null> {
  await collector.counter.flush(req.payload)
  const test = await findAbTest(req.payload, collector.config, key)
  return test ? { test, results: await loadResults(req.payload, collector.config, test) } : null
}

/** Sets a test's numbers to zero. An error message, or null. */
export async function resetNumbers(req: PayloadRequest, collector: AbCollector, key: string): Promise<{ status: number; error: string } | null> {
  if (!designAccess({ req }) || !(await canEditDesign(req))) return { status: 403, error: 'You cannot reset the numbers of this test.' }
  const { config, counter } = collector
  const test = await findAbTest(req.payload, config, key)
  if (!test) return { status: 404, error: 'This test has no numbers yet.' }
  // While its page exists, only someone who may change the page resets its test.
  const exists = (await req.payload.count({ collection: test.pageCollection as never, where: { id: { equals: test.pageId } }, overrideAccess: true }).catch(() => ({ totalDocs: 0 }))).totalDocs > 0
  if (exists && !(await liveRuntimeOf(req.payload).canUpdate(req, test.pageCollection, test.pageId))) return { status: 403, error: 'You cannot change this page.' }
  // The date first: from now on counts go under a new name (`countsKey`). Other servers may write
  // counts from before under the old one for a few more seconds; nobody reads those.
  const resetAt = new Date().toISOString()
  await req.payload.update({ collection: config.slug as never, id: test.id, data: { resetAt } as never, overrideAccess: true, depth: 0 })
  collector.forget(key)
  await counter.flush(req.payload)
  await deleteCounts(req.payload, config.countsSlug, key, { keep: countsKey({ key, resetAt }) })
  return null
}

export function abTestEndpoints(collector: AbCollector): Endpoint[] {
  return [
    {
      path: AB_PATH,
      method: 'post',
      handler: async (req) => {
        await collector.collect(req).catch((error: unknown) => req.payload.logger.error({ err: error, msg: '[websiteBuilder] An A/B test count failed.' }))
        return new Response(null, { status: 204, headers: NO_STORE })
      },
    },
    {
      path: `${AB_PATH}/goals.js`,
      method: 'get',
      handler: () =>
        new Response(AB_GOALS_SCRIPT, {
          headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
        }),
    },
    {
      path: `${AB_PATH}/results`,
      method: 'get',
      handler: async (req) => {
        if (!mayRead(req)) return json({ ok: false, error: 'Sign in to see the numbers.' }, 401)
        const key = String((req.query as Record<string, unknown>)?.test ?? '')
        const found = key ? await currentResults(req, collector, key) : null
        if (!found) return json({ ok: true, test: null, results: null })
        const { status, startedAt, endedAt, resetAt, goal } = found.test
        return json({ ok: true, test: { key, status, startedAt, endedAt, resetAt, goal }, results: found.results })
      },
    },
    {
      path: `${AB_PATH}/reset`,
      method: 'post',
      handler: async (req) => {
        await addDataAndFileToRequest(req)
        const key = String((req.data as Record<string, unknown> | undefined)?.test ?? '')
        const problem = await resetNumbers(req, collector, key)
        return problem ? json({ ok: false, error: problem.error }, problem.status) : json({ ok: true, test: null, results: null })
      },
    },
  ]
}
