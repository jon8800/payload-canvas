'use client'

// The page checks of one editor: the list, what runs, and the fixes. The checks themselves
// (run.ts) load when they run for the first time.

import { applyOperations } from '../../../core'
import type { Operation, StyleTokens } from '../../../core/types'
import type { SuggestItem, SuggestResponse } from '../../../ai/suggest'
import { responseErrorMessage } from '../../../core/responseError'
import { showUndo } from '../notifyToast'
import type { Runtime } from '../runtime'
import { settled } from './settled'
import { createValueStore, type ValueStore } from '../valueStore'
import type { SeoFields } from './run'
import type { CheckFix, PageCheck } from './types'

export type ChecksState = {
  open: boolean
  running: boolean
  /** The last run's list. Null before the first run. */
  list: PageCheck[] | null
  /** Fixed since the last run, by check id: what the fix did ("A red bike by a wall"). */
  fixed: ReadonlyMap<string, string>
  /** The checks a fix works on now. */
  busy: ReadonlySet<string>
  /** The panel opened because someone pressed Publish: it offers to publish. */
  publishing: boolean
  error: string | null
  /** Why the assistant could not write a text, by check id. The person writes it then. */
  notes: ReadonlyMap<string, string>
  ignored: ReadonlySet<string>
}

/** What the checks need from Payload's config. The top bar's button sets it (ChecksButton.tsx). */
export type ChecksSetup = { tokens: StyleTokens; seo: SeoFields; titleOf: (collection: string) => string | null }

type Checks = { state: ValueStore<ChecksState>; setup: ChecksSetup | null; run: number }

const NONE: ReadonlySet<string> = new Set()
const NOTHING_FIXED: ReadonlyMap<string, string> = new Map()
const editors = new WeakMap<Runtime, Checks>()

const ignoreKey = (runtime: Runtime) => {
  const { collection, id } = runtime.doc.meta.get()
  return `payload-builder:ignored-checks:${collection}:${id}`
}

function readIgnored(runtime: Runtime): ReadonlySet<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(ignoreKey(runtime)) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [])
  } catch {
    return NONE
  }
}

function checksOf(runtime: Runtime): Checks {
  let checks = editors.get(runtime)
  if (!checks) {
    checks = {
      state: createValueStore<ChecksState>({ open: false, running: false, list: null, fixed: NOTHING_FIXED, busy: NONE, publishing: false, error: null, notes: NOTHING_FIXED, ignored: readIgnored(runtime) }),
      setup: null,
      run: 0,
    }
    editors.set(runtime, checks)
  }
  return checks
}

export const checksState = (runtime: Runtime): ValueStore<ChecksState> => checksOf(runtime).state

export function setChecksSetup(runtime: Runtime, setup: ChecksSetup) {
  checksOf(runtime).setup = setup
}

const patch = (runtime: Runtime, change: Partial<ChecksState>) => {
  const { state } = checksOf(runtime)
  state.set({ ...state.get(), ...change })
}

/** The checks to show: not ignored. In content mode only what a client may fix (texts, links, the search fields). */
export function shownChecks(runtime: Runtime, state: ChecksState): PageCheck[] {
  const content = runtime.contentMode.get()
  return (state.list ?? []).filter((c) => !state.ignored.has(c.id) && (!content || c.group === 'links' || c.group === 'search' || c.fix?.kind === 'text'))
}

/** Runs every check. A newer run replaces an older one's result. */
export async function checkNow(runtime: Runtime): Promise<PageCheck[]> {
  const checks = checksOf(runtime)
  if (!checks.setup) return []
  const run = ++checks.run
  patch(runtime, { running: true, error: null })
  try {
    const { runChecks } = await import('./run')
    const list = await runChecks({ runtime, ...checks.setup })
    if (run === checks.run) patch(runtime, { running: false, list, fixed: NOTHING_FIXED })
    return list
  } catch (error) {
    if (run === checks.run) patch(runtime, { running: false, error: error instanceof Error ? error.message : String(error) })
    return []
  }
}

export function openChecks(runtime: Runtime) {
  patch(runtime, { open: true, publishing: false })
  void checkNow(runtime)
}

export const closeChecks = (runtime: Runtime) => patch(runtime, { open: false, publishing: false })

export function ignoreCheck(runtime: Runtime, id: string, ignore = true) {
  const next = new Set(checksOf(runtime).state.get().ignored)
  if (ignore) next.add(id)
  else next.delete(id)
  patch(runtime, { ignored: next })
  try {
    localStorage.setItem(ignoreKey(runtime), JSON.stringify([...next].slice(-200)))
  } catch {
    // Storage blocked: ignored until the page reloads.
  }
}

// ---------------------------------------------------------------------------
// Fixing
// ---------------------------------------------------------------------------

/** The assistant can write the missing texts. */
export const canWrite = (runtime: Runtime): boolean => runtime.config.ai?.ready === true

/** True when one click fixes the check, without a text from the person. */
export const fixesItself = (runtime: Runtime, fix: CheckFix | null): boolean => fix !== null && (fix.kind !== 'text' || Boolean(fix.ready) || canWrite(runtime))

/** The longest side of a picture sent for its description. */
const PICTURE_PX = 512

/** The picture as a small JPEG, or null when the browser may not read it (a file on another site). */
function pictureData(image: HTMLImageElement | undefined): string | null {
  if (!image?.naturalWidth) return null
  const scale = Math.min(1, PICTURE_PX / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const paint = canvas.getContext('2d')
  if (!paint) return null
  try {
    paint.fillStyle = '#fff'
    paint.fillRect(0, 0, canvas.width, canvas.height)
    paint.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.8)
  } catch {
    return null
  }
}

type TextFix = Extract<CheckFix, { kind: 'text' }>
type TextCheck = PageCheck & { fix: TextFix }

/** Texts from the assistant, by check id. A check it could not write is in `failed`. */
async function writeTexts(runtime: Runtime, checks: readonly TextCheck[]): Promise<{ texts: Record<string, string>; failed: Record<string, string> }> {
  const failed: Record<string, string> = {}
  const items = checks.flatMap((check): SuggestItem[] => {
    const { fix } = check
    const image = fix.suggest === 'alt' ? pictureData(fix.image) : null
    if (fix.suggest === 'alt' && !image) {
      failed[check.id] = 'The assistant cannot read this picture. Describe it yourself.'
      return []
    }
    return [{ id: check.id, kind: fix.suggest, context: fix.context, ...(image ? { image } : {}) }]
  })
  if (items.length === 0) return { texts: {}, failed }
  const { collection, id } = runtime.doc.meta.get()
  const response = await fetch(`${runtime.config.ai?.endpoint}/suggest`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collection, id, items: items.slice(0, 24), language: runtime.store.getState().locale }),
  })
  if (!response.ok) throw new Error(await responseErrorMessage(response))
  const body = (await response.json()) as SuggestResponse
  if (!body.ok) throw new Error(body.error)
  return { texts: body.texts, failed: { ...failed, ...body.failed } }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Time for the canvas to show the fixes before the page is checked again. */
const RECHECK_MS = 1200

/**
 * Fixes the checks: every change of the layout is one undo step together, then the texts and the
 * page's settings. Then the page is checked again, so the list shows what is left.
 */
export async function fixChecks(runtime: Runtime, checks: readonly PageCheck[]): Promise<void> {
  const list = checks.filter((c) => fixesItself(runtime, c.fix))
  if (list.length === 0) return
  const { state } = checksOf(runtime)
  patch(runtime, { busy: new Set(list.map((c) => c.id)), error: null })
  const fixed = new Map(state.get().fixed)
  const problems: string[] = []

  // One undo step: each fix starts from the layout the fixes before it left.
  let { layout } = runtime.store.getState()
  const ops: Operation[] = []
  const done: string[] = []
  for (const check of list) {
    if (check.fix?.kind !== 'ops') continue
    const own = check.fix.ops(layout)
    const result = own ? applyOperations(layout, own) : null
    if (own && !result?.ok) continue
    if (own && result?.ok) {
      ops.push(...own)
      layout = result.layout
    }
    done.push(check.id)
  }
  if (ops.length === 0 || runtime.store.apply(ops)) {
    for (const id of done) fixed.set(id, '')
    if (ops.length > 0) showUndo(runtime.store, done.length === 1 ? 'Fixed 1 thing' : `Fixed ${done.length} things`)
  } else problems.push(runtime.store.getState().lastError ?? 'The change was refused.')
  patch(runtime, { fixed: new Map(fixed) })

  const texts = list.filter((c): c is TextCheck => c.fix?.kind === 'text')
  let written: Record<string, string> = {}
  if (texts.length > 0 && canWrite(runtime)) {
    try {
      const answer = await writeTexts(runtime, texts)
      written = answer.texts
      patch(runtime, { notes: new Map([...state.get().notes, ...Object.entries(answer.failed)]) })
    } catch (error) {
      problems.push(messageOf(error))
    }
  }
  // One after the other: two of them may write the same group of fields.
  for (const check of list) {
    const { fix } = check
    try {
      if (fix?.kind === 'save' && (await fix.save())) fixed.set(check.id, '')
      if (fix?.kind === 'text') {
        const text = written[check.id] ?? (fix.ready ? fix.value : '')
        if (text && (await fix.save(text))) fixed.set(check.id, text)
      }
    } catch (error) {
      problems.push(messageOf(error))
    }
    patch(runtime, { fixed: new Map(fixed) })
  }
  patch(runtime, { busy: NONE, error: problems[0] ?? null })
  // With an error the list stays, so the message and the row it belongs to stay in view.
  if (problems.length === 0) await recheckSoon(runtime)
}

/** Saves a text the person wrote. */
export async function saveText(runtime: Runtime, check: PageCheck, text: string): Promise<void> {
  if (check.fix?.kind !== 'text' || !text.trim()) return
  patch(runtime, { busy: new Set([check.id]), error: null })
  try {
    if (await check.fix.save(text.trim())) patch(runtime, { fixed: new Map([...checksOf(runtime).state.get().fixed, [check.id, text.trim()]]) })
  } catch (error) {
    patch(runtime, { error: messageOf(error) })
  }
  patch(runtime, { busy: NONE })
}

/** "It is decoration": the picture needs no text. */
export function markDecorative(runtime: Runtime, check: PageCheck) {
  if (check.fix?.kind === 'text' && check.fix.decorative?.()) patch(runtime, { fixed: new Map([...checksOf(runtime).state.get().fixed, [check.id, 'Decoration: screen readers skip it']]) })
}

let recheckTimer: ReturnType<typeof setTimeout> | undefined
/** Everyone who waits for the next check. A new wait starts the time again for all of them. */
let waiting: Array<() => void> = []
function recheckSoon(runtime: Runtime): Promise<void> {
  clearTimeout(recheckTimer)
  return new Promise((resolve) => {
    waiting.push(resolve)
    recheckTimer = setTimeout(() => {
      const done = waiting
      waiting = []
      void checkNow(runtime).finally(() => {
        for (const end of done) end()
      })
    }, RECHECK_MS)
  })
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

/** A check that takes longer than this never holds up a publish. */
const PUBLISH_LIMIT_MS = 5000
const PENDING_LIMIT_MS = 8000

/** Waits until this editor's last edits reached the server, then publishes. */
export async function publishNow(runtime: Runtime): Promise<void> {
  if (!(await settled(() => runtime.live.get()?.pending === true, PENDING_LIMIT_MS))) {
    // Publishing now would leave these edits out. The panel stays, so the person can try again.
    const message = 'Not published: your last changes are still saving. Try again when the top bar says "Saved".'
    if (checksOf(runtime).state.get().open) patch(runtime, { error: message })
    else {
      patch(runtime, { publishing: false })
      runtime.warn(message)
    }
    return
  }
  closeChecks(runtime)
  await runtime.doc.run('publish')
}

/**
 * The Publish button: checks the page first. Without problems it publishes at once. With some, the
 * panel opens and offers to fix them, or to publish anyway. Tips never stop a publish.
 */
export async function publishPage(runtime: Runtime): Promise<void> {
  const checks = checksOf(runtime)
  if (runtime.config.editor?.checkBeforePublish === false || !checks.setup || checks.state.get().publishing) return publishNow(runtime)
  patch(runtime, { publishing: true })
  const limit = new Promise<PageCheck[]>((resolve) => setTimeout(() => resolve([]), PUBLISH_LIMIT_MS))
  await Promise.race([checkNow(runtime), limit])
  const { list, running } = checks.state.get()
  const problems = running || !list ? [] : shownChecks(runtime, checks.state.get()).filter((c) => c.level === 'problem')
  if (problems.length === 0) return publishNow(runtime)
  patch(runtime, { open: true })
}

/** Fixes what one click fixes, then publishes when nothing else needs the person. */
export async function fixAndPublish(runtime: Runtime, checks: readonly PageCheck[]): Promise<void> {
  await fixChecks(runtime, checks)
  const state = checksOf(runtime).state.get()
  // Closed or published meanwhile.
  if (!state.open || !state.publishing || state.error || shownChecks(runtime, state).some((c) => c.level === 'problem')) return
  await publishNow(runtime)
}
