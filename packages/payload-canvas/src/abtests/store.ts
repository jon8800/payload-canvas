// Reads the tests and their numbers. Server-only.

import type { Payload, PayloadRequest, Where } from 'payload'

import type { AbTestsServerConfig } from './config'
import type { AbGoal, AbStatus, AbTestInfo } from './shared'
import { abResults, type AbResults } from './stats'

/** One document of the tests collection. */
export type StoredAbTest = {
  id: string | number
  key: string
  name: string
  blockId: string
  status: AbStatus
  goal: AbGoal
  versions: AbTestInfo['versions']
  pageCollection: string
  pageId: string
  pageTitle: string
  startedAt: string | null
  endedAt: string | null
  resetAt: string | null
}

const str = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
const dateOf = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : typeof value === 'string' && value ? value : null)

export function toStoredTest(doc: Record<string, unknown> | null | undefined): StoredAbTest | null {
  if (!doc || !str(doc.key)) return null
  const versions = Array.isArray(doc.versions) ? (doc.versions as Array<Record<string, unknown> | null>) : []
  return {
    id: doc.id as string | number,
    key: str(doc.key),
    name: str(doc.name) || 'A/B test',
    blockId: str(doc.blockId),
    status: doc.status === 'running' || doc.status === 'finished' ? doc.status : 'draft',
    goal: (str(doc.goal) || 'click') as AbGoal,
    versions: versions.flatMap((version) => (version && str(version.id) ? [{ id: str(version.id), label: str(version.label) || str(version.id) }] : [])),
    pageCollection: str(doc.pageCollection),
    pageId: str(doc.pageId),
    pageTitle: str(doc.pageTitle),
    startedAt: dateOf(doc.startedAt),
    endedAt: dateOf(doc.endedAt),
    resetAt: dateOf(doc.resetAt),
  }
}

/** One test by its key, or null. Full access: the callers check the user. */
export async function findAbTest(payload: Payload, config: AbTestsServerConfig, key: string, req?: PayloadRequest): Promise<StoredAbTest | null> {
  const doc = await payload.db.findOne<Record<string, unknown> & { id: string }>({ collection: config.slug as never, where: { key: { equals: key } }, ...(req ? { req } : {}) } as never)
  return toStoredTest(doc as Record<string, unknown> | null)
}

/**
 * Whose numbers a count belongs to: the test since its last reset. A server that still holds counts
 * from before a reset writes them under the old name, where nobody adds them up.
 */
export const countsKey = (test: Pick<StoredAbTest, 'key' | 'resetAt'>): string => (test.resetAt ? `${test.key}@${Date.parse(test.resetAt).toString(36)}` : test.key)

/** Deletes the counts of a test, from before its resets too. `keep`: the name that counts now (`countsKey`). */
export async function deleteCounts(payload: Payload, slug: string, key: string, options: { keep?: string; req?: PayloadRequest } = {}): Promise<void> {
  const { keep, req } = options
  // The database finds candidates only: `contains` ignores case, and "_" stands for any letter.
  const where: Where = { or: [{ test: { equals: key } }, { test: { contains: `${key}@` } }] }
  const { docs } = await payload.db.find<{ id: string; test?: unknown }>({ collection: slug as never, where, pagination: false, limit: 0, req } as never)
  const ids = docs.filter(({ test }) => test !== keep && (test === key || String(test).startsWith(`${key}@`))).map(({ id }) => id)
  if (ids.length > 0) await payload.db.deleteMany({ collection: slug as never, where: { id: { in: ids } }, req })
}

const DAY_MS = 86_400_000

/** Days the test has collected numbers: from its start (or the last reset) to its end or now. */
export function daysRunning(test: Pick<StoredAbTest, 'startedAt' | 'endedAt' | 'resetAt'>, now = Date.now()): number | null {
  const starts = [test.startedAt, test.resetAt].flatMap((date) => (date ? [Date.parse(date)] : []))
  if (!test.startedAt || starts.length === 0) return null
  return Math.max(0, ((test.endedAt ? Date.parse(test.endedAt) : now) - Math.max(...starts)) / DAY_MS)
}

/** The totals per version. Versions without a row have zeros. */
export async function loadCounts(payload: Payload, config: AbTestsServerConfig, test: Pick<StoredAbTest, 'key' | 'versions' | 'resetAt'>) {
  const { docs } = await payload.db.find<{ version?: unknown; visitors?: unknown; conversions?: unknown; id: string }>({
    collection: config.countsSlug as never,
    where: { test: { equals: countsKey(test) } },
    pagination: false,
    limit: 0,
  } as never)
  return test.versions.map((version) => {
    const rows = docs.filter((row) => row.version === version.id)
    const sum = (field: 'visitors' | 'conversions') => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0)
    return { ...version, visitors: sum('visitors'), conversions: sum('conversions') }
  })
}

export async function loadResults(payload: Payload, config: AbTestsServerConfig, test: StoredAbTest): Promise<AbResults> {
  return abResults(await loadCounts(payload, config, test), { days: daysRunning(test) })
}
