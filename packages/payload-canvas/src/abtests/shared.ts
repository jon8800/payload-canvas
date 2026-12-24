// A/B tests: names, the test a block describes, and the split. Client-safe and small (the site's
// client component imports it): no block definitions, no Payload runtime. docs/guide/ab-testing.md.

import type { Block, Layout } from '../core/types'

/** The block that holds the versions. */
export const AB_TEST_BLOCK = 'abTest'
/** One version of a test, in the test's `versions` slot. */
export const AB_VARIANT_BLOCK = 'abVariant'
/** The slot of the test block that holds its versions. */
export const AB_VERSIONS_SLOT = 'versions'
/** The slot of a version that holds its blocks. */
export const AB_CONTENT_SLOT = 'children'

export const AB_MIN_VERSIONS = 2
export const AB_MAX_VERSIONS = 4

/** Runtime-only prop of a test block, set by `loadLayoutData`: the site counts this test. Never stored. */
export const AB_LIVE_PROP = '$ab'

/**
 * Runtime-only prop of the test and version blocks inside a live saved section: their id in the
 * section. The page gives those blocks ids of its own (`sectionRefBlocks`).
 */
export const AB_ORIGIN_PROP = '$abId'

/** Key in Payload's `config.custom` where the plugin keeps the A/B test settings for the server. */
export const AB_CONFIG_KEY = 'websiteBuilderAbTests'

/** Key in `config.custom` of the collector, for the MCP tools and the assistant: they read the same numbers. */
export const AB_COLLECTOR_KEY = 'websiteBuilderAbCollector'

/** Path below the API route. `POST` counts; `GET …/results` and `POST …/reset` serve the editor. */
export const AB_PATH = '/builder/ab'

/** The browser's local storage key: which version this browser got in each test. */
export const AB_STORAGE_KEY = 'pcab'
/** The browser's local storage key for `setAbTestConsent`. */
export const AB_CONSENT_KEY = 'pcab-ok'
/** The list on `window` that takes the names of custom goals (`trackGoal`). */
export const AB_GOALS_GLOBAL = 'abTestGoals'
/** DOM event (it bubbles) a sent form dispatches from its `<form>`. */
export const AB_FORM_EVENT = 'payload-canvas:form-sent'
/** Window event with the visitor's version, with the option `analytics`. */
export const AB_ANALYTICS_EVENT = 'payload-canvas:ab-test'

export type AbStatus = 'draft' | 'running' | 'finished'
export const AB_GOALS = ['click', 'block', 'form', 'visit', 'event'] as const
export type AbGoal = (typeof AB_GOALS)[number]

/** The letter of a version by its place: A, B, C, D. */
export const versionLetter = (index: number): string => String.fromCharCode(65 + index)

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

export const abStatusOf = (block: Pick<Block, 'props'>): AbStatus => {
  const status = block.props?.status
  return status === 'running' || status === 'finished' ? status : 'draft'
}

export const abGoalOf = (block: Pick<Block, 'props'>): AbGoal => {
  const goal = block.props?.goal
  return AB_GOALS.includes(goal as AbGoal) ? (goal as AbGoal) : 'click'
}

/**
 * The id the numbers are stored under: the block's id. A copied page has the same block ids, so its
 * tests get a `key` of their own (`<block id>-<random>`). The key of another block (a duplicated
 * test) does not count.
 */
export const abTestKey = (block: Pick<Block, 'id' | 'props'>): string => {
  const id = abVersionId(block)
  const key = text(block.props?.key)
  return key.startsWith(`${id}-`) ? key : id
}

/** The id of a version (or a test) as it is stored, also inside a live saved section. */
export const abVersionId = (block: Pick<Block, 'id' | 'props'>): string => text(block.props?.[AB_ORIGIN_PROP]) || block.id

/**
 * A block of a saved section as a page shows it, with `prefix` before its id: test blocks remember
 * their stored id (every page counts for the same test), and the chosen goal blocks follow.
 */
export function withStoredAbIds(block: Block, prefix: string): Block {
  if (block.type !== AB_TEST_BLOCK && block.type !== AB_VARIANT_BLOCK) return block
  const goalBlocks = abGoalBlocks(block)
  return { ...block, props: { ...block.props, [AB_ORIGIN_PROP]: block.id, ...(goalBlocks.length > 0 ? { goalBlocks: goalBlocks.map((id) => `${prefix}${id}`) } : {}) } }
}

/** The blocks whose clicks count, for the goal "a click on one block". */
export const abGoalBlocks = (block: Pick<Block, 'props'>): string[] => {
  const ids = block.props?.goalBlocks
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && id !== '') : []
}

/** The versions of a test, in order. A version hidden in the editor takes no part. */
export function abVersions(block: Pick<Block, 'slots'>, options: { hidden?: boolean } = {}): Block[] {
  return (block.slots?.[AB_VERSIONS_SLOT] ?? []).filter((version) => version.type === AB_VARIANT_BLOCK && (options.hidden || !version.hidden)).slice(0, AB_MAX_VERSIONS)
}

/**
 * The share of each version in percent, whole numbers that add up to 100. A version without a share
 * gets an equal part of what the others leave; with no shares at all the split is equal.
 */
export function splitOf(versions: ReadonlyArray<Pick<Block, 'props'>>): number[] {
  const shares = versions.map((version) => {
    const share = version.props?.share
    return typeof share === 'number' && Number.isFinite(share) && share >= 0 ? share : null
  })
  const set = shares.reduce<number>((sum, share) => sum + (share ?? 0), 0)
  const missing = shares.filter((share) => share === null).length
  const rest = missing > 0 ? (set > 0 ? Math.max(0, 100 - set) / missing : 100 / missing) : 0
  return wholePercents(shares.map((share) => share ?? rest))
}

/** Rounds parts down and gives what is left to the largest remainders, so they add up to `sum`. `skip`: gets nothing. */
function wholeParts(exact: readonly number[], sum: number, skip = -1): number[] {
  const out = exact.map(Math.floor)
  let left = sum - out.reduce((total, part) => total + part, 0)
  const order = exact.map((part, i) => ({ i, rest: part - Math.floor(part) })).filter((entry) => entry.i !== skip)
  for (const { i } of order.toSorted((a, b) => b.rest - a.rest || a.i - b.i)) {
    if (left <= 0) break
    out[i]! += 1
    left -= 1
  }
  return out
}

/** Scales weights to whole percents that add up to 100. All zero: equal parts. */
export function wholePercents(weights: readonly number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.length === 0 ? [] : wholeParts(weights.map((weight) => (total > 0 ? (weight / total) * 100 : 100 / weights.length)), 100)
}

/** The split after version `index` gets `share` percent: the others keep their proportions. */
export function splitWith(split: readonly number[], index: number, share: number): number[] {
  const next = Math.min(100, Math.max(0, Math.round(share)))
  const others = split.map((part, i) => (i === index ? 0 : part))
  const total = others.reduce((sum, part) => sum + part, 0)
  const rest = 100 - next
  const scaled = wholeParts(others.map((part, i) => (i === index ? 0 : total > 0 ? (part / total) * rest : rest / (split.length - 1))), rest, index)
  scaled[index] = next
  return scaled
}

/** The index that `random` (0 to 1) falls on, by weight. A version with weight 0 is never picked. */
export function pickByWeight(weights: readonly number[], random: number): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (!(total > 0)) return 0
  let at = random * total
  for (let i = 0; i < weights.length; i++) {
    at -= weights[i]!
    if (at < 0) return i
  }
  return weights.findLastIndex((weight) => weight > 0)
}

/** A path for comparing addresses: no origin, query, hash or final slash. Null for no address. */
export function goalPath(href: unknown): string | null {
  const value = text(href)
  if (!value || /^(mailto|tel|javascript):/i.test(value) || value.startsWith('#')) return null
  try {
    return new URL(value, 'http://x').pathname.replace(/\/+$/, '') || '/'
  } catch {
    return null
  }
}

/** One test of a layout, as the overview and the count endpoint need it. */
export type AbTestInfo = {
  key: string
  blockId: string
  name: string
  status: AbStatus
  goal: AbGoal
  versions: Array<{ id: string; label: string }>
}

/** The name people read: the test's own name, else "A/B test". */
export const abTestName = (block: Pick<Block, 'props' | 'label'>): string => text(block.props?.name) || text(block.label) || 'A/B test'

export function abTestInfo(block: Block): AbTestInfo {
  return {
    key: abTestKey(block),
    blockId: block.id,
    name: abTestName(block),
    status: abStatusOf(block),
    goal: abGoalOf(block),
    versions: abVersions(block).map((version, i) => ({ id: version.id, label: text(version.label) || `Version ${versionLetter(i)}` })),
  }
}

/** Every test block of a list, at any depth, in page order. */
export function findAbTests(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((block) => [...(block.type === AB_TEST_BLOCK ? [block] : []), ...Object.values(block.slots ?? {}).flatMap(findAbTests)])
}

export const abTestsOf = (layout: Pick<Layout, 'blocks'> | null | undefined): AbTestInfo[] => findAbTests(layout?.blocks ?? []).map(abTestInfo)

/** What the site's client component gets for a running test. Plain data. */
export type AbTestLive = {
  key: string
  name: string
  /** Ids of the versions, in order. */
  versions: string[]
  split: number[]
  /** `p` draft preview, `c` consent needed, `d` respects Do Not Track, `e` tells analytics. */
  flags: string
  /** Where counts go. */
  endpoint: string
  /** What the goals script compares: `p:/thanks` or `e:signup`. Empty for goals the test counts itself. */
  goal: string
  kind: AbGoal
}
