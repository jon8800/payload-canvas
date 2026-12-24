// Operations of an A/B test: make one from blocks on the page, add a version, keep one version.
// Each returns a list for one `apply`, so it is one undo step. Pure, used by the editor, the MCP
// tools and the assistant.

import { placementError, slotLabel, getBlockDefinition } from '../core/blocks'
import { createId } from '../core/ids'
import { applyOperations } from '../core/operations'
import { findBlock, findLocation, indexLayout } from '../core/tree'
import type { Block, BlockDefinition, Layout, Operation, Position } from '../core/types'
import { uniquePropValuesAt, withUniqueProps } from '../core/uniqueProps'
import { htmlIdsOf, withoutTakenHtmlIds } from '../core/attrs'
import {
  AB_CONTENT_SLOT,
  AB_MAX_VERSIONS,
  AB_MIN_VERSIONS,
  AB_TEST_BLOCK,
  AB_VARIANT_BLOCK,
  AB_VERSIONS_SLOT,
  abGoalBlocks,
  abVersions,
  splitOf,
  versionLetter,
} from './shared'

type Blocks = readonly BlockDefinition[]
export type AbOps = { ok: true; ops: Operation[]; testId: string; versionId: string } | { ok: false; error: string }

const fail = (error: string): AbOps => ({ ok: false, error })

/** Makes ids that are not in the layout yet. */
function idMaker(layout: Layout, makeId: () => string): () => string {
  const used = new Set(indexLayout(layout).keys())
  return () => {
    let id = makeId()
    while (used.has(id)) id = makeId()
    used.add(id)
    return id
  }
}

/** Copies with new ids, without HTML ids the page already uses. `ids` gets old id → new id. */
function copies(layout: Layout, blocks: Blocks, list: readonly Block[], parentId: string | null, fresh: () => string, ids = new Map<string, string>()): Block[] {
  const copy = (source: Block): Block => {
    const next: Block = { ...structuredClone(source), id: fresh() }
    ids.set(source.id, next.id)
    if (source.slots) next.slots = Object.fromEntries(Object.entries(source.slots).map(([name, children]) => [name, children.map(copy)]))
    return next
  }
  const taken = htmlIdsOf(layout.blocks)
  const values = uniquePropValuesAt(layout, parentId, blocks)
  return list.map((block) => withUniqueProps(withoutTakenHtmlIds(copy(block), taken), blocks, values))
}

/**
 * Why these blocks cannot become a test, or null. `ids`: blocks next to each other in one list (one
 * block, or a selection).
 */
export function wrapProblem(layout: Layout, blocks: Blocks, ids: readonly string[]): string | null {
  const result = wrapInTestOps(layout, blocks, ids)
  return result.ok ? null : result.error
}

/**
 * "Test another version": a test around the blocks, which become version A (they keep their ids, so
 * comments and forms stay), and a copy of them as version B.
 */
export function wrapInTestOps(layout: Layout, blocks: Blocks, ids: readonly string[], options: { name?: string; props?: Record<string, unknown>; makeId?: () => string } = {}): AbOps {
  if (!getBlockDefinition(blocks, AB_TEST_BLOCK)) return fail('A/B tests are not available here.')
  const places = [...new Set(ids)].map((id) => ({ id, at: findLocation(layout, id), block: findBlock(layout, id) }))
  const first = places[0]
  if (!first?.at) return fail('Pick a block to test.')
  if (places.some(({ at }) => !at || at.parentId !== first.at!.parentId || at.slot !== first.at!.slot)) return fail('Pick blocks that sit next to each other.')
  const list = places.map(({ at, block }) => ({ at: at!, block: block! })).toSorted((a, b) => a.at.index - b.at.index)
  if (list.some(({ at }, i) => at.index !== list[0]!.at.index + i)) return fail('Pick blocks that sit next to each other.')
  const { parentId, slot, index } = list[0]!.at
  if (list.some(({ block }) => block.type === AB_VARIANT_BLOCK)) return fail('This is a version of a test already.')

  const tree = indexLayout(layout)
  for (let id = parentId; id !== null; id = tree.get(id)?.parentId ?? null) {
    const type = tree.get(id)?.block.type
    if (type === AB_TEST_BLOCK) return fail('This is inside a test already. Change its version B, or add another version.')
    // Both versions would send their fields, or a required field would be missing.
    if (type && getBlockDefinition(blocks, type)?.uniqueScope) return fail('Fields inside a form cannot be tested. Test the whole form.')
  }

  const fresh = idMaker(layout, options.makeId ?? createId)
  const testId = fresh()
  const versionA = fresh()
  const versionB = fresh()
  const originals = list.map(({ block }) => block)
  const copyIds = new Map<string, string>()
  const copied = copies(layout, blocks, originals, parentId, fresh, copyIds)
  // A chosen block inside the test counts in its copy too.
  const goalBlocks = abGoalBlocks({ props: options.props }).flatMap((id) => [id, ...(copyIds.has(id) ? [copyIds.get(id)!] : [])])
  const test: Block = {
    id: testId,
    type: AB_TEST_BLOCK,
    props: { ...(options.name?.trim() ? { name: options.name.trim().slice(0, 80) } : {}), goal: 'click', ...options.props, ...(goalBlocks.length > 0 ? { goalBlocks } : {}), status: 'draft' },
    slots: {
      [AB_VERSIONS_SLOT]: [
        { id: versionA, type: AB_VARIANT_BLOCK },
        { id: versionB, type: AB_VARIANT_BLOCK, slots: { [AB_CONTENT_SLOT]: copied } },
      ],
    },
  }
  const to: Position = { parentId, ...(parentId === null ? {} : { slot }), index }
  const ops: Operation[] = [
    { type: 'insert', block: test, to },
    ...originals.map((block, i): Operation => ({ type: 'move', id: block.id, to: { parentId: versionA, slot: AB_CONTENT_SLOT, index: i } })),
  ]
  // The slot rules decide: a list item, a slide or a tab goes only into its own parent.
  const refused = placementError(blocks, layout, parentId, slot, test)
  if (refused) {
    const owner = parentId === null ? null : findBlock(layout, parentId)
    const where = owner ? `\u201c${slotLabel(getBlockDefinition(blocks, owner.type), slot)}\u201d` : 'the page'
    return fail(`A test cannot go into ${where}. Test the block around it instead.`)
  }
  const tried = applyOperations(layout, ops, { blocks })
  if (!tried.ok) return fail('This block works only where it is. Test the block around it instead.')
  return { ok: true, ops, testId, versionId: versionB }
}

/** One more version: a copy of version `from` (default: the last one) at the end. Shares become equal again. */
export function addVersionOps(layout: Layout, blocks: Blocks, testId: string, options: { from?: string; makeId?: () => string } = {}): AbOps {
  const test = findBlock(layout, testId)
  if (test?.type !== AB_TEST_BLOCK) return fail('The test is not on this page.')
  const versions = abVersions(test, { hidden: true })
  if (versions.length >= AB_MAX_VERSIONS) return fail(`A test has at most ${AB_MAX_VERSIONS} versions.`)
  const source = versions.find((version) => version.id === options.from) ?? versions.at(-1)
  const fresh = idMaker(layout, options.makeId ?? createId)
  const versionId = fresh()
  const ids = new Map<string, string>()
  const children = copies(layout, blocks, source?.slots?.[AB_CONTENT_SLOT] ?? [], source?.id ?? null, fresh, ids)
  const goalBlocks = abGoalBlocks(test)
  // A chosen block of the copied version counts in its copy too.
  const more = goalBlocks.flatMap((id) => ids.get(id) ?? [])
  return {
    ok: true,
    testId,
    versionId,
    ops: [
      {
        type: 'insert',
        block: { id: versionId, type: AB_VARIANT_BLOCK, ...(children.length > 0 ? { slots: { [AB_CONTENT_SLOT]: children } } : {}) },
        to: { parentId: testId, slot: AB_VERSIONS_SLOT, index: versions.length },
      },
      ...versions.flatMap((version): Operation[] => (version.props?.share === undefined ? [] : [{ type: 'update', id: version.id, unsetProps: ['share'] }])),
      ...(more.length > 0 ? [{ type: 'update', id: testId, props: { goalBlocks: [...goalBlocks, ...more] } } as Operation] : []),
    ],
  }
}

/** Takes one version out. The others get equal shares when their split no longer makes sense. */
export function removeVersionOps(layout: Layout, testId: string, versionId: string): AbOps {
  const test = findBlock(layout, testId)
  if (test?.type !== AB_TEST_BLOCK) return fail('The test is not on this page.')
  const versions = abVersions(test, { hidden: true })
  if (!versions.some((version) => version.id === versionId)) return fail('This version is not in the test.')
  if (versions.length <= AB_MIN_VERSIONS) return fail(`A test needs ${AB_MIN_VERSIONS} versions. Use one version to end the test.`)
  return { ok: true, testId, versionId, ops: [{ type: 'remove', id: versionId }] }
}

/** The new split as operations, in one step. */
export function splitOps(test: Block, split: readonly number[]): Operation[] {
  const versions = abVersions(test)
  const now = splitOf(versions)
  if (now.every((part, i) => part === split[i])) return []
  return versions.map((version, i) => ({ type: 'update', id: version.id, props: { share: split[i] ?? 0 } }))
}

/**
 * "Use this version": the version's blocks take the place of the test. They move, so they keep their
 * ids. An HTML id only version A had (`#pricing`; copies cannot share it) goes to the block in the
 * same place, so links to it keep working.
 */
export function pickVersionOps(layout: Layout, blocks: Blocks, testId: string, versionId: string): AbOps {
  const test = findBlock(layout, testId)
  const at = findLocation(layout, testId)
  if (test?.type !== AB_TEST_BLOCK || !at) return fail('The test is not on this page.')
  const version = abVersions(test, { hidden: true }).find((v) => v.id === versionId)
  if (!version) return fail('This version is not in the test.')
  const children = version.slots?.[AB_CONTENT_SLOT] ?? []
  const to = (i: number): Position => ({ parentId: at.parentId, ...(at.parentId === null ? {} : { slot: at.slot }), index: at.index + i })
  const anchors = anchorsOf(test, version)
  const ids: Operation[] = anchors.map(({ id, anchor }) => ({ type: 'update', id, attrs: { id: anchor } }))
  const move: Operation[] = [
    ...children.map((block, i): Operation => ({ type: 'move', id: block.id, to: to(i) })),
    { type: 'remove', id: testId },
    ...ids,
  ]
  if (applyOperations(layout, move, { blocks }).ok) return { ok: true, ops: move, testId, versionId }
  // A slot that is full with the test in it: the test goes first.
  const replace: Operation[] = [{ type: 'remove', id: testId }, ...children.map((block, i): Operation => ({ type: 'insert', block, to: to(i) })), ...ids]
  const result = applyOperations(layout, replace, { blocks })
  return result.ok ? { ok: true, ops: replace, testId, versionId } : fail(result.error)
}

/** The HTML ids of version A's outer blocks that the blocks in the same place of `version` lack. */
export function anchorsOf(test: Block, version: Block): Array<{ id: string; anchor: string }> {
  const first = abVersions(test, { hidden: true })[0]
  if (!first || first.id === version.id) return []
  const own = htmlIdsOf([version])
  const originals = first.slots?.[AB_CONTENT_SLOT] ?? []
  return (version.slots?.[AB_CONTENT_SLOT] ?? []).flatMap((block, i) => {
    const anchor = originals[i]?.attrs?.id
    return anchor && !block.attrs?.id && !own.has(anchor) ? [{ id: block.id, anchor }] : []
  })
}

/** The version by its letter ("B"), its place ("2"), its id or its name. */
export function findVersion(test: Block, value: string): Block | undefined {
  const versions = abVersions(test, { hidden: true })
  const wanted = value.trim().replace(/^version\s+/i, '')
  return versions.find((version, i) => version.id === wanted || versionLetter(i) === wanted.toUpperCase() || version.label?.toLowerCase() === value.trim().toLowerCase())
}
