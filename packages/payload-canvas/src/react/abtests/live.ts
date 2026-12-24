// Marks the running tests of a layout for the site (`loadLayoutData`), and reads them for
// `RenderLayout`. Server and client-safe.

import { abTestBlocks } from '../../abtests/blocks'
import { abTestsConfigOf, type AbTestsServerConfig } from '../../abtests/config'
import { AB_LIVE_PROP, AB_TEST_BLOCK, abGoalBlocks, abGoalOf, abStatusOf, abTestKey, abTestName, abVersionId, abVersions, findAbTests, goalPath, splitOf, type AbTestLive } from '../../abtests/shared'
import type { Block, BlockDefinition, Layout } from '../../core/types'

type LiveMark = Pick<AbTestLive, 'endpoint' | 'flags'>
type PluginConfig = { custom?: Record<string, unknown> } | undefined

const lists = new WeakMap<BlockDefinition[], BlockDefinition[]>()

/** A site's own block list with the test blocks the plugin adds, so the page of a goal loads. */
export function withAbTestDefinitions(blocks: BlockDefinition[], config: PluginConfig): BlockDefinition[] {
  const settings = abTestsConfigOf(config)
  if (!settings || blocks.some((block) => block.type === AB_TEST_BLOCK)) return blocks
  let list = lists.get(blocks)
  if (!list) lists.set(blocks, (list = [...blocks, ...abTestBlocks(settings)]))
  return list
}

function flagsOf(settings: AbTestsServerConfig, draft: boolean): string {
  return [draft ? 'p' : '', settings.consent ? 'c' : '', settings.respectDoNotTrack ? 'd' : '', settings.analytics ? 'e' : ''].join('')
}

/**
 * The layout with a mark on each test the page runs. Only marked tests render more than version A.
 * A draft preview marks every test, so a preview link (`?ab=<test>:b`) works before the start;
 * nothing there is stored or counted.
 */
export function markAbTests(layout: Layout, config: PluginConfig, draft: boolean): Layout {
  const settings = abTestsConfigOf(config)
  if (!settings || findAbTests(layout.blocks).length === 0) return layout
  const mark: LiveMark = { endpoint: settings.endpoint, flags: flagsOf(settings, draft) }
  const visit = (list: Block[]): Block[] =>
    list.map((block) => {
      const runs = block.type === AB_TEST_BLOCK && (draft || abStatusOf(block) === 'running')
      return {
        ...block,
        ...(runs ? { props: { ...block.props, [AB_LIVE_PROP]: mark } } : {}),
        ...(block.slots ? { slots: Object.fromEntries(Object.entries(block.slots).map(([name, children]) => [name, visit(children)])) } : {}),
      }
    })
  return { ...layout, blocks: visit(layout.blocks) }
}

const markOf = (block: Block): LiveMark | null => (block.props?.[AB_LIVE_PROP] as LiveMark | undefined) ?? null

/** True when the site renders the block as a test: it is marked and has two versions to show. */
export const runsHere = (block: Block): boolean => markOf(block) !== null && abVersions(block).length > 1

/** The test as its client component needs it. `href`: the resolved address of the goal "Visit a page". */
export function liveAbTest(block: Block, href: unknown): AbTestLive {
  const versions = abVersions(block)
  const kind = abGoalOf(block)
  const path = kind === 'visit' ? goalPath(href) : null
  const event = kind === 'event' && typeof block.props?.goalEvent === 'string' ? block.props.goalEvent.trim() : ''
  return {
    ...markOf(block)!,
    key: abTestKey(block),
    name: abTestName(block),
    versions: versions.map(abVersionId),
    split: splitOf(versions),
    kind,
    goal: path ? `p:${path}` : event ? `e:${event}` : '',
  }
}

/** The blocks whose clicks count, with the keys of their tests. Null without such a goal. */
export function goalBlocksOf(layout: Layout): Map<string, string> | null {
  const found = new Map<string, string>()
  for (const test of findAbTests(layout.blocks)) {
    if (!runsHere(test) || abGoalOf(test) !== 'block') continue
    for (const id of abGoalBlocks(test)) found.set(id, [found.get(id), abTestKey(test)].filter(Boolean).join(' '))
  }
  return found.size > 0 ? found : null
}
