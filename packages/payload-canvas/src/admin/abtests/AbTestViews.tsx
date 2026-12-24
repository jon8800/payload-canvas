// The A/B tests collection in the admin: the cells of its list (name, page, result) and the
// numbers on a test's own page. Server components.

import { Link } from '@payloadcms/ui'
import type { DefaultServerCellComponentProps, Payload, UIFieldServerProps } from 'payload'
import { cache } from 'react'

import { abCollectorOf } from '../../abtests/endpoints'
import { ResultsList } from '../../abtests/ResultsList'
import { loadResults, toStoredTest, type StoredAbTest } from '../../abtests/store'
import type { AbResults } from '../../abtests/stats'
import { builderViewPath, editViewPath } from '../../plugin/links'
import '../editor/abtest/abtest.css'

const resultsOf = cache(async (payload: Payload, key: string, load: () => Promise<AbResults | null>) => load())

async function readResults(payload: Payload, test: StoredAbTest): Promise<AbResults | null> {
  const collector = abCollectorOf(payload)
  if (!collector) return null
  return resultsOf(payload, test.key, async () => {
    await collector.counter.flush(payload)
    return loadResults(payload, collector.config, test)
  })
}

/** The test on its page in the builder, while it is there; else the test's own page with its numbers. */
function hrefOf(payload: Payload, slug: string, test: StoredAbTest): string {
  const admin = payload.config.routes.admin
  return test.status === 'finished' ? editViewPath(admin, slug, test.id) : builderViewPath(admin, test.pageCollection, test.pageId, { block: test.blockId })
}

export function AbTestNameCell({ payload, collectionConfig, rowData }: DefaultServerCellComponentProps) {
  const test = toStoredTest(rowData as Record<string, unknown>)
  if (!test) return null
  return (
    <Link href={hrefOf(payload, collectionConfig.slug, test)} prefetch={false}>
      {test.name}
    </Link>
  )
}

export function AbTestPageCell({ payload, rowData }: DefaultServerCellComponentProps) {
  const test = toStoredTest(rowData as Record<string, unknown>)
  if (!test) return null
  return (
    <Link href={builderViewPath(payload.config.routes.admin, test.pageCollection, test.pageId)} prefetch={false}>
      {test.pageTitle || test.pageId}
    </Link>
  )
}

/** What the numbers say, and how many visitors they come from. */
export async function AbTestLeaderCell({ payload, rowData }: DefaultServerCellComponentProps) {
  const test = toStoredTest(rowData as Record<string, unknown>)
  const results = test ? await readResults(payload, test) : null
  if (!test || !results) return null
  if (test.status === 'draft' && results.visitors === 0) return <span className="builder-ab-cell__sub">{'\u2013'}</span>
  return (
    <span className="builder-ab-cell">
      <span>{results.sentence}</span>
      {results.visitors > 0 ? (
        <span className="builder-ab-cell__sub">
          {results.visitors.toLocaleString('en-AU')} {results.visitors === 1 ? 'visitor' : 'visitors'}
        </span>
      ) : null}
    </span>
  )
}

/** The numbers on a test's own page: they stay after the test left its page. */
export async function AbTestResultsView({ payload, data }: UIFieldServerProps) {
  const test = toStoredTest(data as Record<string, unknown>)
  const results = test ? await readResults(payload, test) : null
  if (!test || !results) return null
  return (
    <div className="builder-ab builder-ab--page">
      <p className="builder-ab__say">{results.sentence}</p>
      <ResultsList
        versions={results.versions}
        leader={results.verdict === 'winner' || results.verdict === 'leading' ? results.leader : null}
        early={results.verdict === 'none' || results.verdict === 'early'}
      />
      <p className="builder-ab__counts">
        <Link href={builderViewPath(payload.config.routes.admin, test.pageCollection, test.pageId, { block: test.blockId })} prefetch={false}>
          Open the page in the builder
        </Link>
      </p>
    </div>
  )
}
