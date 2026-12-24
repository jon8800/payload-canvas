'use client'

// What people do with an A/B test in the builder. Each change is one undo step.

import { findBlock, findLocation } from '../../../core'
import { indexLayout } from '../../../core/tree'
import type { Block, Layout } from '../../../core/types'
import { addVersionOps, pickVersionOps, splitOps, wrapInTestOps } from '../../../abtests/ops'
import { AB_CONTENT_SLOT, AB_MAX_VERSIONS, AB_TEST_BLOCK, AB_VARIANT_BLOCK, abGoalBlocks, abGoalOf, abStatusOf, abVersions, versionLetter, type AbStatus } from '../../../abtests/shared'
import type { MenuEntry } from '../menu/Menu'
import { blockName, innerTitle } from '../names'
import { showUndo } from '../notifyToast'
import type { Runtime } from '../runtime'
import { publishState } from '../topbar/document'

/** True when this editor offers A/B tests: the option is on and the layout can hold the blocks. */
export const offersAbTests = (runtime: Pick<Runtime, 'config'>): boolean => Boolean(runtime.config.abTests)

/** The test around a block (or the block itself), and the version it is in. */
export function testAround(layout: Layout, id: string): { test: Block; version: Block | null } | null {
  const tree = indexLayout(layout)
  let version: Block | null = null
  for (let entry = tree.get(id); entry; entry = entry.parentId === null ? undefined : tree.get(entry.parentId)) {
    if (entry.block.type === AB_VARIANT_BLOCK) version = entry.block
    if (entry.block.type === AB_TEST_BLOCK) return { test: entry.block, version }
  }
  return null
}

/** How long a new version may take to reach the canvas. */
const DRAW_MS = 3000

/** Shows a version on the canvas without selecting it. Waits until the canvas has drawn it. */
export function showVersion(runtime: Runtime, versionId: string, until = Date.now() + DRAW_MS): void {
  if (runtime.iframeRef.current?.contentDocument?.querySelector(`[data-ab-variant="${CSS.escape(versionId)}"]`)) {
    runtime.postToCanvas({ type: 'scrollIntoView', id: versionId })
  } else if (Date.now() < until) setTimeout(() => showVersion(runtime, versionId, until), 50)
}

/**
 * "Test another version": the blocks (next to each other in one list) become version A, and a copy
 * version B, which the canvas shows, ready to change. Says why when it is not possible.
 */
export function testAnotherVersion(runtime: Runtime, ids: readonly string[]): boolean {
  const { layout } = runtime.store.getState()
  const first = ids[0] ? findBlock(layout, ids[0]) : null
  const name = first ? innerTitle(first) || blockName(first, runtime.blockLabel(first.type)) : ''
  const result = wrapInTestOps(layout, runtime.config.blocks, ids, { name })
  if (!result.ok) {
    runtime.warn(result.error)
    return false
  }
  if (!runtime.store.apply(result.ops, { select: result.testId })) return false
  runtime.inspectorTab.set('block')
  showVersion(runtime, result.versionId)
  showUndo(runtime.store, 'Version B is a copy. Change it on the canvas, then start the test')
  return true
}

/** One more version, a copy of the last one. */
export function addVersion(runtime: Runtime, testId: string): void {
  const result = addVersionOps(runtime.store.getState().layout, runtime.config.blocks, testId)
  if (!result.ok) return runtime.warn(result.error)
  if (!runtime.store.apply(result.ops, { select: testId })) return
  showVersion(runtime, result.versionId)
  const test = findBlock(runtime.store.getState().layout, testId)
  showUndo(runtime.store, `Added version ${versionLetter(test ? abVersions(test, { hidden: true }).length - 1 : 1)}, a copy of the one before`)
}

/** The entries for the block menu. None where A/B tests are off, or on a version itself. */
export function abTestMenu(runtime: Runtime, block: Block): MenuEntry[] {
  if (!offersAbTests(runtime) || block.type === AB_VARIANT_BLOCK) return []
  if (block.type === AB_TEST_BLOCK) {
    return [{ icon: 'abTest', label: 'Add a version', disabled: abVersions(block, { hidden: true }).length >= AB_MAX_VERSIONS, run: () => addVersion(runtime, block.id) }]
  }
  return [{ icon: 'abTest', label: 'Test another version', run: () => testAnotherVersion(runtime, [block.id]) }]
}

/** The entry for several selected blocks: they become one version. Only for blocks next to each other. */
export function abTestSelectionMenu(runtime: Runtime, ids: readonly string[]): MenuEntry[] {
  if (!offersAbTests(runtime)) return []
  const possible = wrapInTestOps(runtime.store.getState().layout, runtime.config.blocks, ids).ok
  return [{ icon: 'abTest', label: 'Test another version', disabled: !possible, run: () => testAnotherVersion(runtime, ids) }]
}

/** "Use this version": its blocks take the place of the test. The page still has to be published. */
export function applyVersion(runtime: Runtime, testId: string, versionId: string): void {
  const { layout } = runtime.store.getState()
  const test = findBlock(layout, testId)
  const letter = test ? versionLetter(abVersions(test, { hidden: true }).findIndex((version) => version.id === versionId)) : ''
  const result = pickVersionOps(layout, runtime.config.blocks, testId, versionId)
  if (!result.ok) return runtime.warn(result.error)
  const first = test ? abVersions(test, { hidden: true }).find((version) => version.id === versionId)?.slots?.[AB_CONTENT_SLOT]?.[0]?.id : undefined
  if (!runtime.store.apply(result.ops, { select: first ?? null })) return
  showUndo(runtime.store, runtime.doc.meta.get().drafts ? `Version ${letter} replaced the test. Publish to show it to everyone` : `Version ${letter} replaced the test`)
}

export function setSplit(runtime: Runtime, testId: string, split: readonly number[]): void {
  const test = findBlock(runtime.store.getState().layout, testId)
  const ops = test ? splitOps(test, split) : []
  if (ops.length > 0) runtime.store.apply(ops, { mergeKey: `ab-split:${testId}` })
}

/** What stops a start, in words. Null when the test can start. */
export function startProblem(layout: Layout, test: Block): string | null {
  const versions = abVersions(test)
  if (versions.length < 2) return 'The test needs two versions that show on the site.'
  const empty = versions.findIndex((version) => (version.slots?.[AB_CONTENT_SLOT]?.length ?? 0) === 0)
  if (empty > 0) return `Version ${versionLetter(empty)} is empty. Add something to it.`
  const goal = abGoalOf(test)
  if (goal === 'block' && !abGoalBlocks(test).some((id) => findLocation(layout, id))) return 'Choose the block people should click.'
  const page = test.props?.goalPage as { type?: string; url?: unknown; reference?: { value?: unknown } | null } | undefined
  if (goal === 'visit' && !(page?.type === 'reference' ? page.reference?.value : page?.url)) return 'Choose the page people should visit.'
  if (goal === 'event' && !(typeof test.props?.goalEvent === 'string' && test.props.goalEvent.trim())) return 'Enter the name of the event.'
  return null
}

/** The text of a version without its ids, to see whether two versions are still the same. */
function contentOf(blocks: readonly Block[]): unknown {
  return blocks.map(({ id: _id, attrs, slots, ...rest }) => {
    const { id: _anchor, ...others } = attrs ?? {}
    return { ...rest, attrs: others, slots: Object.entries(slots ?? {}).map(([name, list]) => [name, contentOf(list)]) }
  })
}

/** The first version that is still an exact copy of version A, as its letter. */
export function sameAsFirst(test: Block): string | null {
  const [first, ...others] = abVersions(test).map((version) => JSON.stringify(contentOf(version.slots?.[AB_CONTENT_SLOT] ?? [])))
  const same = others.findIndex((content) => content === first)
  return same < 0 ? null : versionLetter(same + 1)
}

/** Sends the last edits to the server first: publishing waits for them. */
async function settled(runtime: Runtime): Promise<boolean> {
  const ready = () => publishState(runtime.doc.meta.get(), runtime.doc.busy.get(), runtime.live.get()).canPublish
  if (ready()) return true
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      off()
      clearTimeout(timer)
      resolve(value)
    }
    const off = runtime.live.subscribe(() => ready() && done(true))
    const timer = setTimeout(() => done(ready()), 8000)
  })
}

/**
 * Starts or stops the test and publishes the page, so it happens for visitors. When the page cannot
 * be published, the test goes back to what it was (the editor lists the problems).
 */
export async function setTestStatus(runtime: Runtime, testId: string, status: AbStatus): Promise<boolean> {
  const test = findBlock(runtime.store.getState().layout, testId)
  if (!test) return false
  const before = abStatusOf(test)
  if (before !== status && !runtime.store.apply({ type: 'update', id: testId, props: { status } })) return false
  if (!runtime.doc.meta.get().drafts) return true
  if ((await settled(runtime)) && (await runtime.doc.run('publish'))) return true
  if (before !== status && findBlock(runtime.store.getState().layout, testId)) runtime.store.apply({ type: 'update', id: testId, props: { status: before } })
  return false
}

const pathTo = (block: Block, id: string): Array<[string, number]> | null => {
  for (const [slot, list] of Object.entries(block.slots ?? {})) {
    for (const [i, child] of list.entries()) {
      if (child.id === id) return [[slot, i]]
      const below = pathTo(child, id)
      if (below) return [[slot, i], ...below]
    }
  }
  return null
}

/** The chosen block, and the block of the same type in the same place of the other versions. */
export function withCounterparts(test: Block, id: string): string[] {
  const versions = abVersions(test, { hidden: true })
  const home = versions.find((version) => pathTo(version, id))
  const path = home ? pathTo(home, id) : null
  if (!home || !path) return [id]
  const at = (version: Block) => path.reduce<Block | undefined>((block, [slot, i]) => block?.slots?.[slot]?.[i], version)
  const type = at(home)?.type
  return versions.flatMap((version) => {
    const block = at(version)
    return block && block.type === type ? [block.id] : []
  })
}
