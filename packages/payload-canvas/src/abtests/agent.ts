// What the MCP tools and the editor's assistant share: making a test, reading its numbers, keeping a
// version. Server-only.

import type { Layout, Operation, BlockDefinition } from '../core/types'
import { findBlock } from '../core/tree'
import type { AbCollector } from './collect'
import { currentResults } from './endpoints'
import { findVersion, pickVersionOps, wrapInTestOps, type AbOps } from './ops'
import { AB_CONTENT_SLOT, AB_GOALS, AB_TEST_BLOCK, abStatusOf, abTestKey, abTestName, abVersions, findAbTests, splitOf, versionLetter, type AbGoal } from './shared'
import { percentText } from './stats'
import type { PayloadRequest } from 'payload'

/** When and how to test, for the assistant's prompt and the MCP tool. */
export const AB_TESTS_GUIDE = [
  'A/B tests show each visitor one version of a block or section and count which one reaches the goal more often. Use one when the user wants to try another version, compare two ideas or "test" something.',
  'createAbTest wraps blocks (they stay as version A) and copies them as version B. Then change version B only, with applyOperations "update" on the new ids. Change one idea per test: the headline, the button text or the picture. Two changes at once say nothing about either.',
  'A new test does not run. To start it, set its props.status to "running" and publish the page; "finished" stops it. Start or publish only when the user asks for it.',
  'Read the numbers with getAbTestResults and repeat its "summary". Never call a version the winner when the verdict is not "winner". pickAbTestWinner replaces the test with one version (the user undoes it in one step); the page must be published after it.',
  'Do not change the versions of a running test: the numbers of the old and the new version would mix.',
].join('\n')

export type CreateAbTestInput = { blockIds: unknown; name?: unknown; goal?: unknown; goalPage?: unknown; goalEvent?: unknown; goalBlocks?: unknown }

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : typeof value === 'string' && value ? [value] : [])

/** The operations of createAbTest, checked. */
export function createAbTestOps(layout: Layout, blocks: readonly BlockDefinition[], input: CreateAbTestInput): AbOps {
  const goal = (input.goal ?? 'click') as AbGoal
  if (!AB_GOALS.includes(goal)) return { ok: false, error: `"goal" must be one of: ${AB_GOALS.join(', ')}.` }
  const goalBlocks = texts(input.goalBlocks)
  const missing = goalBlocks.find((id) => !findBlock(layout, id))
  if (missing) return { ok: false, error: `"goalBlocks" names "${missing}", which is not in the layout.` }
  if (goal === 'block' && goalBlocks.length === 0) return { ok: false, error: 'The goal "block" needs "goalBlocks": the ids of the blocks people should click.' }
  if (goal === 'visit' && !texts(input.goalPage)[0]) return { ok: false, error: 'The goal "visit" needs "goalPage": the address, for example "/thanks".' }
  if (goal === 'event' && !texts(input.goalEvent)[0]) return { ok: false, error: 'The goal "event" needs "goalEvent": the name the site reports.' }
  return wrapInTestOps(layout, blocks, texts(input.blockIds), {
    name: texts(input.name)[0],
    props: {
      goal,
      ...(goal === 'visit' ? { goalPage: { type: 'url', url: texts(input.goalPage)[0] } } : {}),
      ...(goal === 'event' ? { goalEvent: texts(input.goalEvent)[0]!.trim() } : {}),
      ...(goal === 'block' ? { goalBlocks } : {}),
    },
  })
}

/** The operations of pickAbTestWinner. `version`: a letter, an id or a name. */
export function pickWinnerOps(layout: Layout, blocks: readonly BlockDefinition[], testId: unknown, version: unknown): AbOps {
  const test = typeof testId === 'string' ? findBlock(layout, testId) : null
  if (test?.type !== AB_TEST_BLOCK) return { ok: false, error: `There is no test "${String(testId)}". Tests on this page: ${findAbTests(layout.blocks).map((t) => `${t.id} (${abTestName(t)})`).join(', ') || 'none'}.` }
  const found = typeof version === 'string' ? findVersion(test, version) : undefined
  if (!found) return { ok: false, error: `The test has the versions ${abVersions(test, { hidden: true }).map((_, i) => versionLetter(i)).join(', ')}. Pass one of them as "version".` }
  return pickVersionOps(layout, blocks, test.id, found.id)
}

/** The blocks an agent changes next: version B, with its new ids. */
export const versionBlocks = (ops: readonly Operation[], versionId: string) =>
  ops.flatMap((op) => (op.type === 'insert' ? abVersions(op.block, { hidden: true }).filter((version) => version.id === versionId).flatMap((version) => version.slots?.[AB_CONTENT_SLOT] ?? []) : []))

/** The tests of a layout with their numbers, in the words the editor uses. */
export async function describeTests(req: PayloadRequest, collector: AbCollector | null, layout: Layout, testId?: string): Promise<unknown[]> {
  const tests = findAbTests(layout.blocks).filter((test) => !testId || test.id === testId)
  return Promise.all(
    tests.map(async (test) => {
      const versions = abVersions(test)
      const split = splitOf(versions)
      const found = collector ? await currentResults(req, collector, abTestKey(test)) : null
      const results = found?.results
      const onSite = found?.test.status === 'running'
      return {
        testId: test.id,
        name: abTestName(test),
        status: abStatusOf(test),
        onSite,
        ...(abStatusOf(test) === 'running' && !onSite ? { note: 'The page is not published with this test yet, so nothing counts.' } : {}),
        ...(found?.test.startedAt ? { startedAt: found.test.startedAt } : {}),
        verdict: results?.verdict ?? 'none',
        summary: results?.sentence ?? 'No visitors yet.',
        ...(results?.moreVisitors ? { moreVisitorsNeeded: results.moreVisitors } : {}),
        versions: versions.map((version, i) => {
          const numbers = results?.versions.find((entry) => entry.id === version.id)
          return {
            version: versionLetter(i),
            id: version.id,
            ...(version.label ? { name: version.label } : {}),
            sharePercent: split[i],
            visitors: numbers?.visitors ?? 0,
            conversions: numbers?.conversions ?? 0,
            ...(numbers?.rate != null ? { rate: percentText(numbers.rate), chanceToBeBest: percentText(numbers.best, 0) } : {}),
          }
        }),
      }
    }),
  )
}
