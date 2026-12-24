'use client'

// A selected A/B test in the inspector: what happens now and what to do next, the numbers of each
// version, the settings, the split. `AbTestBanner` shows above any block inside a test.

import { Button, ConfirmationModal, useModal } from '@payloadcms/ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { findBlock } from '../../../core'
import { indexLayout } from '../../../core/tree'
import type { Block, Layout } from '../../../core/types'
import { isLinkField } from '../../../blocks/link'
import { ResultsList } from '../../../abtests/ResultsList'
import {
  AB_CONTENT_SLOT,
  AB_MAX_VERSIONS,
  AB_TEST_BLOCK,
  AB_VARIANT_BLOCK,
  abGoalBlocks,
  abGoalOf,
  abStatusOf,
  abTestKey,
  abTestName,
  abVersions,
  splitOf,
  splitWith,
  versionLetter,
  type AbStatus,
} from '../../../abtests/shared'
import type { AbVersionResult } from '../../../abtests/stats'
import { useContentMode } from '../contentMode'
import { Icon } from '../icons'
import { blockSummary } from '../names'
import { useRuntime, type Runtime } from '../runtime'
import { useEditor } from '../store'
import { useModalA11y } from '../ui/modalA11y'
import { Select, type SelectEntry } from '../ui/Select'
import { Slider } from '../ui/Slider'
import { useValue } from '../valueStore'
import { addVersion, applyVersion, sameAsFirst, setSplit, setTestStatus, showVersion, startProblem, testAround, withCounterparts } from './actions'
import { resetResults, useAbResults } from './useResults'
import './abtest.css'

const STATUS_TEXT: Record<AbStatus, string> = { draft: 'Not started', running: 'Running', finished: 'Stopped' }

const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'long' })

/** The top of the inspector's Content tab for a test. */
export function AbTestPanel({ block }: { block: Block }) {
  const runtime = useRuntime()
  const contentMode = useContentMode(runtime)
  const key = abTestKey(block)
  const { state, reload } = useAbResults(runtime, key)
  const layout = useEditor(runtime.store, (s) => s.layout)
  const meta = useValue(runtime.doc.meta)
  const busy = useValue(runtime.doc.busy)
  const { openModal } = useModal()
  const [working, setWorking] = useState(false)
  const startSlug = `builder-ab-start-${block.id}`
  const stopSlug = `builder-ab-stop-${block.id}`
  const resetSlug = `builder-ab-reset-${block.id}`
  useModalA11y(startSlug, { alert: true })
  useModalA11y(stopSlug, { alert: true })
  useModalA11y(resetSlug, { alert: true })

  const status = abStatusOf(block)
  const live = state?.data?.test ?? null
  const results = state?.data?.results ?? null
  const onSite = live?.status === 'running'
  const problem = startProblem(layout, block)
  const same = sameAsFirst(block)
  const versions = abVersions(block, { hidden: true })
  const winnerAt = results?.verdict === 'winner' ? versions.findIndex((version) => version.id === results.leader) : -1
  const winner = winnerAt < 0 ? null : { id: versions[winnerAt]!.id, letter: versionLetter(winnerAt) }
  const early = !results || results.verdict === 'none' || results.verdict === 'early'
  // The names and order of the editor, with the numbers of the site.
  const rows = versions.map((version, i): AbVersionResult => {
    const label = version.label?.trim() || `Version ${versionLetter(i)}`
    const found = results?.versions.find((result) => result.id === version.id)
    return found ? { ...found, label } : { id: version.id, label, visitors: 0, conversions: 0, rate: null, change: null, best: 0 }
  })

  const change = async (next: AbStatus) => {
    setWorking(true)
    if (await setTestStatus(runtime, block.id, next)) reload()
    setWorking(false)
  }

  return (
    <div className="builder-ab">
      <div className="builder-ab__status" data-state={onSite ? 'running' : status}>
        <span className="builder-ab__dot" aria-hidden="true" />
        <span>{onSite && live?.startedAt ? `Running since ${dayText(live.startedAt)}` : status === 'running' ? 'Not on the site yet' : STATUS_TEXT[status]}</span>
      </div>
      <p className="builder-ab__say" aria-live="polite">
        {sentence({ status, onSite, same, loaded: state !== null, error: state?.error ?? null, results: results?.sentence ?? null, hasNumbers: (results?.visitors ?? 0) > 0 })}
      </p>

      {contentMode ? null : (
        <div className="builder-ab__actions">
          {winner ? (
            <Button buttonStyle="primary" size="small" margin={false} disabled={working || busy !== null} onClick={() => applyVersion(runtime, block.id, winner.id)}>
              Use version {winner.letter}
            </Button>
          ) : null}
          {status === 'running' && onSite ? (
            <Button buttonStyle="secondary" size="small" margin={false} disabled={working || busy !== null} onClick={() => openModal(stopSlug)}>
              Stop test
            </Button>
          ) : (
            <Button buttonStyle={winner ? 'secondary' : 'primary'} size="small" margin={false} disabled={working || busy !== null || problem !== null} onClick={() => (meta.drafts ? openModal(startSlug) : void change('running'))}>
              {working ? 'Starting…' : 'Start test'}
            </Button>
          )}
          {versions.length < AB_MAX_VERSIONS && !onSite ? (
            <Button buttonStyle="secondary" size="small" margin={false} onClick={() => addVersion(runtime, block.id)}>
              Add version
            </Button>
          ) : null}
        </div>
      )}
      {problem && !contentMode && !onSite ? <p className="builder-field-note">{problem}</p> : null}

      {(results?.visitors ?? 0) > 0 || status !== 'draft' ? (
        <ResultsList
          versions={rows}
          leader={results?.verdict === 'winner' || results?.verdict === 'leading' ? results.leader : null}
          early={early}
          actions={rows.map((version, i) => (
            <VersionActions
              key={version.id}
              runtime={runtime}
              testId={block.id}
              version={version.id}
              index={i}
              preview={onSite && meta.url ? `${meta.url}?ab=${key}:${versionLetter(i).toLowerCase()}` : null}
              locked={contentMode}
            />
          ))}
        />
      ) : (
        <ul className="builder-ab__versions">
          {versions.map((version, i) => (
            <li key={version.id} className="builder-ab__version">
              <div className="builder-ab__version-head">
                <span className="builder-ab__letter" aria-hidden="true">
                  {versionLetter(i)}
                </span>
                <span className="builder-ab__version-name">{rows[i]!.label}</span>
              </div>
              <VersionActions runtime={runtime} testId={block.id} version={version.id} index={i} preview={null} locked={contentMode} />
            </li>
          ))}
        </ul>
      )}

      {!contentMode && (results?.visitors ?? 0) > 0 ? (
        <button type="button" className="builder-ab__text-button" onClick={() => openModal(resetSlug)}>
          Reset numbers
        </button>
      ) : null}

      <ConfirmationModal
        modalSlug={startSlug}
        heading="Start the test?"
        body={`${same ? `Version ${same} is still the same as version A. ` : ''}This publishes the page with all its changes. Each visitor then sees one version and keeps it.`}
        confirmLabel="Publish and start"
        onConfirm={() => void change('running')}
      />
      <ConfirmationModal
        modalSlug={stopSlug}
        heading="Stop the test?"
        body="This publishes the page with all its changes. Everyone sees version A again, until you use another version. The numbers stay."
        confirmLabel="Publish and stop"
        onConfirm={() => void change('finished')}
      />
      <ConfirmationModal
        modalSlug={resetSlug}
        heading="Reset the numbers?"
        body="This deletes the visitors and results of every version. You cannot undo it. Visitors keep the version they have, and only new visitors count."
        confirmLabel="Reset numbers"
        onConfirm={async () => {
          const error = await resetResults(runtime, key)
          if (error) runtime.warn(error)
          else runtime.notify('The numbers start again from zero')
          reload()
        }}
      />
    </div>
  )
}

type SentenceInput = { status: AbStatus; onSite: boolean; same: string | null; loaded: boolean; error: string | null; results: string | null; hasNumbers: boolean }

function sentence({ status, onSite, same, loaded, error, results, hasNumbers }: SentenceInput): string {
  if (error) return error
  if (!loaded) return 'Loading the numbers…'
  if (status === 'running' && !onSite) return 'Publish the page to start the test.'
  if (onSite && status !== 'running') return 'The site still runs this test. Publish the page to stop it.'
  if ((onSite || hasNumbers) && results) return results
  if (status === 'finished') return 'Everyone sees version A. Use the version you want to keep.'
  return same ? `Version ${same} is a copy of version A. Change one thing in it, for example the headline.` : 'Ready to test. Check what counts as a success, then start.'
}

type VersionActionsProps = { runtime: Runtime; testId: string; version: string; index: number; preview: string | null; locked: boolean }

function VersionActions({ runtime, testId, version, index, preview, locked }: VersionActionsProps) {
  const letter = versionLetter(index)
  return (
    <div className="builder-ab__version-actions">
      <button type="button" className="builder-ab__text-button" aria-label={`Show version ${letter} on the canvas`} onClick={() => showVersion(runtime, version)}>
        Show
      </button>
      {preview ? (
        <a className="builder-ab__text-button" href={preview} target="_blank" rel="noopener noreferrer" aria-label={`Open the page with version ${letter} in a new tab`} data-tooltip="A link for you: it does not count">
          Preview
        </a>
      ) : null}
      {locked ? null : (
        <button type="button" className="builder-ab__text-button" aria-label={`Use version ${letter}`} data-tooltip="Ends the test and keeps this version" onClick={() => applyVersion(runtime, testId, version)}>
          Use this version
        </button>
      )}
    </div>
  )
}

/** Under the settings of a test: the block of the goal "Click a block you choose", and the split. */
export function AbTestSettings({ block }: { block: Block }) {
  const runtime = useRuntime()
  if (useContentMode(runtime)) return null
  return (
    <div className="builder-ab builder-ab--settings">
      {abGoalOf(block) === 'block' ? <GoalBlocks block={block} runtime={runtime} /> : null}
      <SplitField block={block} runtime={runtime} />
    </div>
  )
}

function SplitField({ block, runtime }: { block: Block; runtime: Runtime }) {
  const versions = abVersions(block)
  const split = splitOf(versions)
  const end = () => runtime.store.endMerge()
  if (versions.length < 2) return null
  return (
    <fieldset className="builder-ab__field">
      <legend className="field-label">Visitors per version</legend>
      {versions.length === 2 ? (
        <div className="builder-ab__split">
          <span>A {split[0]}%</span>
          <Slider aria-label="Percent of visitors who see version A" value={split[0]!} min={0} max={100} step={5} onValueChange={(value) => setSplit(runtime, block.id, [value, 100 - value])} onValueCommitted={end} />
          <span>B {split[1]}%</span>
        </div>
      ) : (
        versions.map((version, i) => (
          <div key={version.id} className="builder-ab__split builder-ab__split--one">
            <span>{versionLetter(i)}</span>
            <Slider aria-label={`Percent of visitors who see version ${versionLetter(i)}`} value={split[i]!} min={0} max={100} onValueChange={(value) => setSplit(runtime, block.id, splitWith(split, i, value))} onValueCommitted={end} />
            <span>{split[i]}%</span>
          </div>
        ))
      )}
      <p className="field-description">Only new visitors follow a change. The others keep their version.</p>
    </fieldset>
  )
}

/** Block types with something to click: links and buttons, and any block with a link of its own. */
const CLICKED = new Set(['button', 'link', 'menu', 'popup', 'filterLink', 'formSubmit'])

function clickable(runtime: Runtime, block: Block): boolean {
  if (CLICKED.has(block.type)) return true
  const definition = runtime.config.blocks.find((def) => def.type === block.type)
  return definition?.type !== AB_TEST_BLOCK && (definition?.fields ?? []).some(isLinkField)
}

function GoalBlocks({ block, runtime }: { block: Block; runtime: Runtime }) {
  const layout = useEditor(runtime.store, (s) => s.view)
  const chosen = abGoalBlocks(block)
  const nameOf = (item: Block) => blockSummary(item, runtime.blockLabel(item.type))
  const set = (ids: string[]) => runtime.store.apply({ type: 'update', id: block.id, props: { goalBlocks: ids } })
  return (
    <div className="builder-ab__field">
      <span className="field-label">Block people should click</span>
      {chosen.map((id) => {
        const item = findBlock(layout, id)
        const around = item ? testAround(layout, id) : null
        const place = around?.test.id === block.id && around.version ? `, version ${versionLetter(abVersions(block, { hidden: true }).findIndex((v) => v.id === around.version!.id))}` : ''
        return (
          <div key={id} className="builder-ab__chosen">
            <span>{item ? `${nameOf(item)}${place}` : 'A block that is no longer on the page'}</span>
            <button type="button" className="builder-editor__icon-button" aria-label={`Remove ${item ? nameOf(item) : 'the missing block'}`} onClick={() => set(chosen.filter((other) => other !== id))}>
              <Icon name="close" size={12} />
            </button>
          </div>
        )
      })}
      <Select
        aria-label="Block people should click"
        placeholder={chosen.length > 0 ? 'Add another block' : 'Choose a block'}
        value={null}
        options={goalOptions(runtime, layout, block, nameOf, new Set(chosen))}
        onValueChange={(id) => id && set([...new Set([...chosen, ...withCounterparts(findBlock(layout, block.id) ?? block, id)])])}
      />
    </div>
  )
}

function goalOptions(runtime: Runtime, layout: Layout, test: Block, nameOf: (block: Block) => string, chosen: ReadonlySet<string>): SelectEntry[] {
  const tree = indexLayout(layout)
  const groups = new Map<string, Array<{ value: string; label: string }>>()
  const versions = abVersions(test, { hidden: true })
  for (const { block } of tree.values()) {
    if (chosen.has(block.id) || !clickable(runtime, block)) continue
    const around = testAround(layout, block.id)
    const version = around?.test.id === test.id ? versions.findIndex((v) => v.id === around.version?.id) : -1
    const group = version >= 0 ? `In version ${versionLetter(version)}` : 'On the page'
    groups.set(group, [...(groups.get(group) ?? []), { value: block.id, label: nameOf(block) }])
  }
  return [...groups].toSorted(([a], [b]) => a.localeCompare(b)).map(([group, options]) => ({ group, options }))
}

/** Above a block inside a test: which version it is in, and what a change does while the test runs. */
export function AbTestBanner({ blockId }: { blockId: string }): ReactNode {
  const runtime = useRuntime()
  const layout = useEditor(runtime.store, (s) => s.layout)
  const around = testAround(layout, blockId)
  if (!around?.version || around.test.id === blockId) return null
  const { test, version } = around
  const running = abStatusOf(test) === 'running'
  const letter = versionLetter(abVersions(test, { hidden: true }).findIndex((v) => v.id === version.id))
  return (
    <div className={`builder-editor__block-problems${running ? ' builder-editor__block-problems--warning' : ' builder-ab__banner'}`} role="note">
      <Icon name={running ? 'warning' : 'abTest'} size={14} />
      <div>
        <p>
          Version {letter} of the test “{abTestName(test)}”.{running ? ' The test is running: a change here mixes the numbers of the old and the new version.' : ''}
        </p>
        <button type="button" className="builder-ab__text-button" onClick={() => runtime.store.select(test.id)}>
          {running ? 'See the test' : 'Test settings'}
        </button>
      </div>
    </div>
  )
}

/**
 * Says it once per test when the content of a running test changes, also for an edit on the canvas
 * with the inspector closed. Blocks never change in place, so comparing the objects is enough.
 */
export function useRunningTestWarning(runtime: Runtime): void {
  const warned = useRef(new Set<string>())
  useEffect(() => {
    const contentsOf = (layout: Layout) => {
      const found = new Map<string, unknown[]>()
      for (const { block } of indexLayout(layout).values()) {
        if (block.type !== AB_TEST_BLOCK || abStatusOf(block) !== 'running') continue
        found.set(
          block.id,
          abVersions(block, { hidden: true }).flatMap((version) => version.slots?.[AB_CONTENT_SLOT] ?? []),
        )
      }
      return found
    }
    if (!runtime.config.abTests) return
    let last = runtime.store.getState().layout
    let before = contentsOf(last)
    return runtime.store.subscribe(() => {
      const { layout } = runtime.store.getState()
      if (layout === last) return
      last = layout
      const now = contentsOf(layout)
      for (const [id, blocks] of now) {
        const old = before.get(id)
        if (!old || warned.current.has(id) || (old.length === blocks.length && old.every((block, i) => block === blocks[i]))) continue
        warned.current.add(id)
        runtime.warn('This test is running. After you publish the change, reset its numbers to compare fairly.')
      }
      before = now
    })
  }, [runtime])
}

/** True for the blocks whose inspector this file fills. */
export const isAbBlock = (type: string): boolean => type === AB_TEST_BLOCK || type === AB_VARIANT_BLOCK
