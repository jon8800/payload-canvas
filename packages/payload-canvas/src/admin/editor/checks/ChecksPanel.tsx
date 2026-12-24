'use client'

// The page checks panel: what a visitor would trip over, by area, each with a button that fixes
// it. It floats over the inspector and stays open while the person works on the canvas.

import { useEffect, useRef, useState } from 'react'

import { Icon } from '../icons'
import { useRuntime } from '../runtime'
import { useContentMode } from '../contentMode'
import { useValue, useValueSelector } from '../valueStore'
import { checkNow, checksState, closeChecks, canWrite, fixAndPublish, fixChecks, fixesItself, ignoreCheck, markDecorative, publishNow, saveText, shownChecks } from './state'
import { GROUP_LABELS, type CheckGroup, type PageCheck } from './types'
import './checks.css'

const GROUPS = Object.keys(GROUP_LABELS) as CheckGroup[]
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function ChecksPanel() {
  const runtime = useRuntime()
  useContentMode(runtime)
  const state = useValue(checksState(runtime))
  const { list, running, fixed, busy, publishing, error } = state
  const shown = shownChecks(runtime, state)
  const left = shown.filter((c) => !fixed.has(c.id))
  const problems = left.filter((c) => c.level === 'problem')
  const easy = left.filter((c) => !state.notes.has(c.id) && fixesItself(runtime, c.fix))
  const ignored = (list ?? []).filter((c) => state.ignored.has(c.id))
  const working = busy.size > 0
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus({ preventScroll: true }), [])

  const summary = running && !list ? 'Checking the page on a laptop and a phone…' : left.length === 0 ? null : [problems.length > 0 && count(problems.length, 'problem', 'problems'), left.length > problems.length && count(left.length - problems.length, 'tip', 'tips')].filter(Boolean).join(', ')

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- only Escape, and stops editor shortcuts
    <section
      ref={panel}
      className="builder-checks"
      aria-label="Page checks"
      tabIndex={-1}
      onKeyDown={(e) => {
        // Keys stay in the panel: Delete in a text field never deletes a block.
        e.stopPropagation()
        if (e.key === 'Escape') closeChecks(runtime)
      }}
    >
      <header className="builder-checks__head">
        <h2 className="builder-checks__title">{publishing ? 'Before you publish' : 'Page checks'}</h2>
        <button type="button" className="builder-editor__icon-button" aria-label="Check again" data-tooltip="Check again" disabled={running || working} onClick={() => void checkNow(runtime)}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="builder-editor__icon-button" aria-label="Close" onClick={() => closeChecks(runtime)}>
          <Icon name="close" />
        </button>
      </header>
      {(summary || running) && (
        <output className="builder-checks__summary" data-busy={running || undefined}>
          {summary ?? 'Checking again…'}
        </output>
      )}
      {error && (
        <p className="builder-checks__error" role="alert">
          {error}
        </p>
      )}
      <div className="builder-checks__body">
        {!list && running && <Skeleton />}
        {list && left.length === 0 && !running && <AllGood fixed={fixed.size} />}
        {GROUPS.map((group) => {
          const items = shown.filter((c) => c.group === group)
          if (items.length === 0) return null
          return (
            <section key={group} className="builder-checks__group" aria-label={GROUP_LABELS[group]}>
              <h3 className="builder-checks__group-title">{GROUP_LABELS[group]}</h3>
              <ul>
                {items.map((check) => (
                  <Row key={check.id} check={check} done={fixed.get(check.id)} busy={busy.has(check.id)} disabled={working} />
                ))}
              </ul>
            </section>
          )
        })}
        {ignored.length > 0 && (
          <details className="builder-checks__ignored">
            <summary>{count(ignored.length, 'ignored check', 'ignored checks')}</summary>
            <ul>
              {ignored.map((check) => (
                <li key={check.id}>
                  <span>{check.title}</span>
                  <button type="button" className="builder-checks__link" onClick={() => ignoreCheck(runtime, check.id, false)}>
                    Show again
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {(easy.length > 0 || publishing) && (
        <footer className="builder-checks__foot">
          {publishing && (
            <button type="button" className="builder-checks__secondary" disabled={working} onClick={() => void publishNow(runtime)}>
              Publish anyway
            </button>
          )}
          {easy.length > 0 ? (
            <button type="button" className="builder-checks__primary" disabled={working || running} onClick={() => void (publishing ? fixAndPublish(runtime, easy) : fixChecks(runtime, easy))}>
              {working ? 'Fixing…' : `Fix ${easy.length < left.length ? `${easy.length} of ${left.length}` : easy.length === 1 ? '1 thing' : `all ${easy.length}`}${publishing && easy.length === left.length ? ' and publish' : ''}`}
            </button>
          ) : (
            publishing &&
            problems.length === 0 && (
              <button type="button" className="builder-checks__primary" disabled={working} onClick={() => void publishNow(runtime)}>
                Publish
              </button>
            )
          )}
        </footer>
      )}
    </section>
  )
}

function AllGood({ fixed }: { fixed: number }) {
  return (
    <div className="builder-checks__good">
      <span className="builder-checks__good-icon">
        <Icon name="check" size={20} />
      </span>
      <p>{fixed > 0 ? 'All fixed.' : 'This page is in good shape.'}</p>
      <p className="builder-checks__detail">Contrast, headings, picture descriptions, links, search results and the phone layout look right.</p>
    </div>
  )
}

function Row({ check, done, busy, disabled }: { check: PageCheck; done: string | undefined; busy: boolean; disabled: boolean }) {
  const runtime = useRuntime()
  const { fix } = check
  const note = useValueSelector(checksState(runtime), (s) => s.notes.get(check.id))
  const auto = !note && fixesItself(runtime, fix)
  const [writing, setWriting] = useState(false)
  const { blockId } = check
  const show = blockId
    ? () => {
        runtime.inspectorTab.set('block')
        runtime.store.select(blockId)
      }
    : check.open === 'settings'
      ? () => runtime.doc.openSettings()
      : null
  // The block lights up on the canvas while the pointer is on its row.
  const point = (on: boolean) => blockId && runtime.store.hover(on ? blockId : null)
  if (done !== undefined) {
    return (
      <li className="builder-checks__row" data-level="done">
        <span className="builder-checks__mark">
          <Icon name="check" size={12} />
        </span>
        <div className="builder-checks__text">
          <p className="builder-checks__name">Fixed: {check.title}</p>
          {done && <p className="builder-checks__detail">“{done}”</p>}
        </div>
      </li>
    )
  }
  return (
    <li className="builder-checks__row" data-level={check.level} onPointerEnter={() => point(true)} onPointerLeave={() => point(false)}>
      <span className="builder-checks__mark">
        <Icon name={check.level === 'problem' ? 'warning' : 'info'} size={14} />
      </span>
      <div className="builder-checks__text">
        <p className="builder-checks__name">
          <span className="builder-checks__sr">{check.level === 'problem' ? 'Problem: ' : 'Tip: '}</span>
          {check.title}
        </p>
        <p className="builder-checks__detail">{note ?? check.detail}</p>
        {writing && fix?.kind === 'text' ? (
          <TextField check={check} busy={busy} onCancel={() => setWriting(false)} />
        ) : (
          <p className="builder-checks__actions">
            {fix && auto && (
              <button type="button" className="builder-checks__fix" disabled={disabled} onClick={() => void fixChecks(runtime, [check])}>
                {fix.kind === 'text' && canWrite(runtime) && <Icon name="sparkle" size={12} />}
                {busy ? 'Fixing…' : fix.label}
              </button>
            )}
            {fix?.kind === 'text' && (
              <button type="button" className={auto ? 'builder-checks__link' : 'builder-checks__fix'} disabled={disabled} onClick={() => setWriting(true)}>
                {auto ? 'Write it myself' : `${fix.label}…`}
              </button>
            )}
            {show && (blockId || !fix) && (
              <button type="button" className={fix ? 'builder-checks__link' : 'builder-checks__fix'} onClick={show}>
                {blockId ? 'Show' : 'Open settings'}
              </button>
            )}
          </p>
        )}
      </div>
      <button type="button" className="builder-checks__ignore" aria-label={`Ignore: ${check.title}`} data-tooltip="Ignore" onClick={() => ignoreCheck(runtime, check.id)}>
        <Icon name="close" size={12} />
      </button>
    </li>
  )
}

/** Rows without content while the first check runs, so the panel does not jump when the list arrives. */
function Skeleton() {
  return (
    <div className="builder-checks__skeleton" aria-hidden="true">
      {[62, 48, 55].map((width) => (
        <div key={width}>
          <span style={{ width: `${width}%` }} />
          <span style={{ width: '88%' }} />
        </div>
      ))}
    </div>
  )
}

function TextField({ check, busy, onCancel }: { check: PageCheck; busy: boolean; onCancel: () => void }) {
  const runtime = useRuntime()
  const fix = check.fix?.kind === 'text' ? check.fix : null
  const [value, setValue] = useState(fix?.value ?? '')
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => field.current?.focus(), [])
  if (!fix) return null
  const save = () => void saveText(runtime, check, value)
  return (
    <form
      className="builder-checks__form"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label>
        <span className="builder-checks__label">{fix.field}</span>
        <textarea
          ref={field}
          rows={fix.multiline ? 4 : 2}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              save()
            }
          }}
        />
      </label>
      <p className="builder-checks__actions">
        <button type="submit" className="builder-checks__fix" disabled={busy || !value.trim()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {fix.decorative && (
          <button type="button" className="builder-checks__link" data-tooltip="Screen readers skip the picture" onClick={() => markDecorative(runtime, check)}>
            It is only decoration
          </button>
        )}
        <button type="button" className="builder-checks__link" onClick={onCancel}>
          Cancel
        </button>
      </p>
    </form>
  )
}
