// Multiplayer document sessions: the server-authoritative state of every open document.
//
// One session per "collection:id", created on the first connection or commit. It holds the
// layout at sequence `seq`. Commits apply in arrival order (all or nothing), raise `seq` by 1 and
// go to every connection. The session saves the draft after a pause (debounced), and the save
// hook takes the layout from the session while it is open (see plugin/hook.ts). A failed save
// goes to the editors as `saveFailed` and is tried again with backoff while commits are unsaved.
//
// In-process only: with more than one app server, route each document to one server (sticky
// routing), because the session state lives in memory.

import { AsyncLocalStorage } from 'node:async_hooks'

import { contentModeProblem } from '../core/contentMode'
import { sameJson } from '../core/fieldSemantics'
import { indexLayout, normalizeLayout } from '../core/tree'
import type { BlockDefinition, Layout, LocaleSettings, Operation } from '../core/types'
import { validateLayout, type LayoutError } from '../core/validate'
import { actorFromUser, payloadErrorMessage, resolveOperations, splitLayoutErrors, type LiveDocStore } from './apply'
import { createSessionLeases, LEASE_RENEW_MS, OPEN_ELSEWHERE_MESSAGE, openElsewhere } from './lease'
import { createKeyedMutex } from './mutex'
import { sameValue } from './fieldsGuard'
import { JSON_CODEC, type LayoutCodec } from './storage'
import { writeKey, type WriteGate } from './writeGate'
import type {
  Awareness,
  CollaboratorInfo,
  LiveActor,
  LiveAwarenessEvent,
  LiveCollaboratorsEvent,
  LiveCommitEvent,
  LiveFlushResponse,
  LiveSaveFailedEvent,
  LiveSavedEvent,
  LiveSessionEvent,
  MultiplayerEvent,
} from './types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The document a session belongs to. */
export type SessionTarget = {
  collection: string
  /** The document id, in the type the collection uses (a number for number ids, else text). */
  id: string | number
  /** Name of the layout field. */
  field: string
  /** The collection has drafts: the session saves drafts. */
  drafts: boolean
  /** The collection has draft autosave: the session updates the autosave version in place. */
  autosave?: boolean
  /**
   * How the field stores the layout. Left out: the builder's JSON layout. A Payload blocks field
   * is read and written with its codec (live/storage.ts), so it stays the one source of truth.
   */
  codec?: LayoutCodec
}

/** Timers and clock. Tests pass fakes. */
export type SessionTimers = {
  now(): number
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

export type SessionManagerOptions = {
  timers?: SessionTimers
  /** Pause after the last commit before the draft is saved. Default 1000 ms. */
  persistDebounceMs?: number
  /** Longest time a commit waits for its save while commits keep coming. Default 5000 ms. */
  persistMaxWaitMs?: number
  /** How long an idle, saved session stays in memory without connections. Default 60 s. */
  evictAfterMs?: number
  /** How long an AI stays in the collaborator list after its last commit. Default 30 s. */
  aiIdleMs?: number
  /** Commits kept for replay after a reconnect. Default 500. */
  logSize?: number
  /**
   * Waits before the next try after the 1st, 2nd, … failed save. The last value repeats while the
   * session has unsaved commits. Default 2 s, 5 s, 15 s, then every 30 s.
   */
  retryDelaysMs?: number[]
  logger?: { error(message: string, error?: unknown): void }
  /**
   * The write gate (live/writeGate.ts). The session's save holds it from before it reads the
   * layout to the commit, so a save of the document outside the session never lands in between.
   */
  gate?: WriteGate
}

/** Sends one event to one connection. `id` is the SSE event id (set on session and commit events). */
export type SessionSend = (event: MultiplayerEvent, id?: string) => void

export type ConnectArgs = {
  target: SessionTarget
  store: LiveDocStore
  clientId: string
  user: unknown
  /** Resume point of a reconnect: the last seq the client applied, and its session id. */
  after?: { seq: number; sessionId?: string }
  send: SessionSend
  /** Ends the connection's stream. Called when the same clientId connects again. */
  close?: () => void
}

export type Connection = {
  self: CollaboratorInfo
  sessionId: string
  /** True when the server replayed missed commits instead of sending a `session` event. */
  replayed: boolean
  leave(): void
}

export type CommitArgs = {
  target: SessionTarget
  store: LiveDocStore
  /** The user the draft is saved as (`overrideAccess: false`). Check update access before. */
  user: unknown
  actor: LiveActor
  /** Operations, or a function that builds them from the current session layout. */
  ops: unknown[] | ((layout: Layout) => Operation[] | string)
  blocks: BlockDefinition[]
  clientId?: string
  batchId?: string
  baseSeq?: number
  /**
   * Field access of block props: returns why the user may not make this change, or null. Runs
   * after the operations apply and before anything changes (the whole batch is refused, 403).
   */
  access?: (args: { before: Layout; after: Layout; ops: readonly Operation[]; doc: Record<string, unknown> }) => Promise<string | null>
  /** The document's locales: `update` operations with a `locale` write that locale's values. */
  localization?: LocaleSettings | null
  /**
   * The user has no design rights (`editor.canEditDesign`): only content changes are allowed
   * (core/contentMode.ts). Anything else refuses the whole batch (403).
   */
  contentOnly?: boolean
}

export type CommitResult =
  | {
      ok: true
      seq: number
      sessionId: string
      layout: Layout
      /** The operations as broadcast (duplicates turned into inserts). */
      ops: Operation[]
      warnings: LayoutError[]
    }
  | { ok: false; status: number; error: string; seq: number; errors?: LayoutError[] }

/**
 * A read-only view of an open session. `doc` is the document as the session last read it, without
 * the layout field (a read after a save may still run: access checks use `currentDoc`).
 * `resetting`: a Restore or Revert of the document runs, and the caller is not its own save. Its
 * layout may still be rolled back, so no other save may store it. `adopting`: a committed save's
 * hook changes wait for the session lock. The stored document holds them and `layout` does not
 * yet, so no save may store `layout` until they are in it.
 */
export type SessionSnapshot = { sessionId: string; seq: number; layout: Layout; doc: Record<string, unknown>; resetting?: true; adopting?: true }

/**
 * What one save did to the layout through the props' hooks: the layout it got (`input`, the
 * session's layout at `seq`) and the layout it stored (`output`). `sessionId`: the session the save
 * read. Changes from a save of another session are applied, but never count as saved.
 */
export type SavedHookChanges = { input: Layout; output: Layout; seq: number; sessionId?: string }

/** The actor of the commits that bring hook changes from a save to the editors. */
export const FIELD_HOOKS_ACTOR: LiveActor = { type: 'user', id: 'system:field-hooks', label: 'Field hooks' }

/** What a save outside the session stored: the saved document's `updatedAt` and `_status`. */
export type SavedInfo = { updatedAt?: unknown; status?: unknown; fields?: readonly string[] }

export interface SessionManager {
  /** Opens the session (loading the draft) and adds a connection. Initial events go to `send` first. */
  connect(args: ConnectArgs): Promise<Connection>
  commit(args: CommitArgs): Promise<CommitResult>
  /**
   * Relays a collaborator's awareness to the others. False when the client is not connected, or
   * when `owner` (the sender's actor id) is given and the connection belongs to someone else.
   */
  awareness(collection: string, id: string | number, clientId: string, awareness: unknown, owner?: string): boolean
  /**
   * Removes a connection at once (a tab that closes or reloads), instead of waiting for the
   * heartbeat to notice. Same `owner` rule as `awareness`. False when the client is not connected.
   */
  disconnect(collection: string, id: string | number, clientId: string, owner?: string): boolean
  /** The open session of a document, or null. Never loads. */
  peek(collection: string, id: string | number): SessionSnapshot | null
  /**
   * Records that a save outside the session stored the layout at `seq` (the save-hook guard),
   * and tells the editors with a `saved` event. Call it after the save committed: it reads the
   * document's other fields again (`currentDoc`). `info.sessionId`: the session the guard read.
   * When the session has another id now (a reset, or the session closed and opened again), the
   * save counts as a completed write, and none of the session's commits count as saved.
   */
  markSaved(collection: string, id: string | number, seq: number, info?: SavedInfo & { sessionId?: string }): void
  /**
   * A save outside the session (the save-hook guard) stored the session's layout at `seq` after
   * the props' hooks changed it. The changed values go to every editor as a commit; a value someone
   * changed again since that save keeps their change.
   */
  adoptSaved(collection: string, id: string | number, changes: SavedHookChanges): void
  /** Sends an event to every editor of an open session. False when no session is open. */
  broadcast(collection: string, id: string | number, event: MultiplayerEvent): boolean
  /**
   * A save outside the session committed (the Edit view, REST, the Local API). Editors hear of it.
   * With `layoutChanged` (a field that stores its own layout, a Payload blocks field), that save is
   * the truth: the session reads the stored value again and replays its own unsaved commits on top,
   * before its next save. Every call reads the document's other fields again (`currentDoc`), so
   * call it after the save committed. No-op without an open session.
   */
  externalSaved(collection: string, id: string | number, info: SavedInfo & { layoutChanged?: boolean }): void
  /**
   * The document's other fields (not the builder field) as stored now. Every committed save of the
   * document (the session's own, and any from outside, also one that left the layout alone) reads
   * them again; this waits for those reads. Throws when the last read failed and a new one fails
   * too: a check must never run on fields it cannot trust. Null without an open session. Never
   * takes the write gate or the session's lock (a plain read), so it cannot wait on a save.
   */
  currentDoc(collection: string, id: string | number): Promise<Record<string, unknown> | null>
  /**
   * Runs `check` with `currentDoc`, and again while a save committed during the check changed the
   * fields (so the answer always belongs to the fields as stored when it returns), at most
   * 3 times. Throws when the fields cannot be read or keep changing. Null without an open session.
   */
  withCurrentDoc<T>(collection: string, id: string | number, check: (doc: Record<string, unknown>) => Promise<T>): Promise<{ value: T } | null>
  /**
   * Replaces the layout of an open session as a whole (Revert to published). Unsaved commits are
   * dropped: the caller saves the new layout. `stored`: the field value the caller stores (a Payload
   * blocks field's next save builds on it). The session gets a new id, and every editor gets a
   * fresh `session` event with `reset: true`. False when no session is open.
   */
  reset(collection: string, id: string | number, layout: Layout, stored?: unknown): Promise<boolean>
  /**
   * `reset`, then `save` (the caller's save of that layout: Revert, a version restore). When `save`
   * throws, the session gets back what the reset replaced: its layout, its stored value and its
   * unsaved commits, saved or unsaved as they were (unsaved commits never count as saved, and a
   * session without any stays saved: nothing new is written), and every editor gets that layout
   * again (`reset: true`). Commits made on the new layout meanwhile go. The error is thrown on.
   * Without an open session it only runs `save`.
   */
  resetFor<T>(collection: string, id: string | number, layout: Layout, stored: unknown, save: () => Promise<T>): Promise<T>
  /**
   * Saves now if the session has unsaved commits (also during a retry wait). Resolves when the
   * save ends: `ok: false` with the reason when it failed (the session keeps retrying). First waits
   * for an active Restore or Revert and for the queued hook changes of committed saves.
   */
  flush(collection: string, id: string | number): Promise<LiveFlushResponse>
  /** Saves every session with unsaved commits. */
  flushAll(): Promise<void>
  /** Saves every session and gives its documents free for another server. The server stops. */
  stop(): Promise<void>
  /** Documents this server holds open (live/lease.ts). */
  leases(): number
  /** Number of sessions with unsaved commits. */
  unsaved(): number
  /** Number of sessions in memory. For tests. */
  size(): number
}

/** Session key of a document. */
export function channelKey(collection: string, id: string | number): string {
  return `${collection}:${id}`
}

// ---------------------------------------------------------------------------
// Collaborator identity
// ---------------------------------------------------------------------------

/**
 * 10 distinct colors with no blue, cyan, indigo or violet: the editor's own selection frame uses
 * Payload's blue accent (about 200°), so collaborator colors stay away from 180–265°. Each is
 * dark enough for white text (contrast 4.5:1 or more) and visible on light and dark canvases.
 */
export const COLLABORATOR_COLORS = [
  '#dc2626', // red
  '#c2410c', // orange
  '#a16207', // amber
  '#4d7c0f', // lime
  '#15803d', // green
  '#9333ea', // purple
  '#a21caf', // fuchsia
  '#be185d', // pink
  '#57534e', // stone
  '#3f3f46', // zinc
] as const

/** A stable color per user id (FNV-1a hash). */
export function collaboratorColor(userId: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return COLLABORATOR_COLORS[(hash >>> 0) % COLLABORATOR_COLORS.length]
}

/** Display name of a person: `name`, then the local part of `email`, then "Someone". */
export function collaboratorName(user: unknown): string {
  const u = (user ?? {}) as { name?: unknown; email?: unknown }
  if (typeof u.name === 'string' && u.name.trim()) return u.name.trim()
  if (typeof u.email === 'string' && u.email) return u.email.split('@')[0] || u.email
  return 'Someone'
}

const MAX_ID = 200

function nullableId(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_ID ? value : null
}

function unit(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Keeps only the known awareness keys with the right types, so the relay never forwards junk. */
export function sanitizeAwareness(value: unknown): Awareness | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const c = v.cursor as Record<string, unknown> | null | undefined
  const x = unit(c?.x)
  const y = unit(c?.y)
  const width = unit(v.canvasWidth)
  const locale = typeof v.locale === 'string' && /^[\w-]{1,20}$/.test(v.locale) ? v.locale : null
  const field = typeof v.field === 'string' && /^[\w.-]{1,200}$/.test(v.field) ? v.field : null
  return {
    selectedId: nullableId(v.selectedId),
    hoveredId: nullableId(v.hoveredId),
    cursor: c && typeof c === 'object' && x !== null && y !== null ? { blockId: nullableId(c.blockId), x, y } : null,
    canvasWidth: width !== null && width > 0 ? Math.round(width) : null,
    ...(locale ? { locale } : {}),
    ...(field ? { field } : {}),
  }
}

// ---------------------------------------------------------------------------
// The manager
// ---------------------------------------------------------------------------

type Member = {
  token: number
  /** Actor id of the person or AI behind the connection, e.g. "user:1". */
  owner: string
  info: CollaboratorInfo
  awareness: Awareness | null
  /** Null for AI collaborators: they have no stream. */
  send: SessionSend | null
  close?: () => void
  aiTimer?: unknown
}

type Session = {
  key: string
  sessionId: string
  target: SessionTarget
  store: LiveDocStore
  layout: Layout
  /** The document as last read (load, every committed save), without the layout field. */
  doc: Record<string, unknown>
  seq: number
  log: LiveCommitEvent[]
  /** Blocking problems the layout already had, so old data never blocks new commits. Null until the first commit. */
  knownBlocking: Set<string> | null
  members: Map<string, Member>
  /** User of the last commit. The draft is saved as this user. */
  user: unknown
  persistedSeq: number
  /** Completed writes, including a save whose following read or reconciliation fails. */
  completedWrites: number
  firstDirtyAt: number | null
  persistTimer: unknown
  persisting: Promise<void> | null
  /** Failed saves in a row. While above 0, `persistTimer` is the retry (backoff), not the debounce. */
  failures: number
  /** The last failed save, until a save works. Sent to editors that connect meanwhile. */
  saveError: LiveSaveFailedEvent | null
  evictTimer: unknown
  /** A save outside the session changed the stored layout: read it again before the next save. */
  externalPending: boolean
  /**
   * Counts the outside saves that changed the stored layout. A read that started before the newest
   * of them may miss it, so it leaves that save pending.
   */
  externalGen: number
  /**
   * The operations of the commits not saved yet (seq above `persistedSeq`), as they apply to the
   * current layout. A save from outside replays them on the stored layout, as often as needed;
   * the commit log is for reconnects and is cleared then.
   */
  unsaved: { seq: number; ops: Operation[] }[]
  /** The field's value as last read from the database (load, outside saves, own saves). */
  stored: unknown
  /**
   * Every row id the stored value has held while the session was open (a Payload blocks field):
   * the document's own rows. A re-inserted row keeps such an id; copies from elsewhere get new ones.
   */
  ownRowIds: Set<string>
  /**
   * The session's save is writing now (it holds the write gate). A save only waiting for the gate
   * is not: a save from outside that stores the session's layout meanwhile counts as saved.
   */
  writing: boolean
  /** The newest read of the stored document after a committed save, while it runs. */
  docRefresh: Promise<void> | null
  /** Counts the reads of the document: an older read never replaces a newer one. */
  docGen: number
  /** The newest read failed: `doc` may be older than the stored document, so checks may not use it. */
  docFailed: boolean
  /** Raised each time a read finds any value of `doc` changed (`updatedAt` included). */
  docVersion: number
  /** The newest queued adoption of a save's hook changes (`queueAdopt`), until it runs. */
  adopting: Promise<void> | null
  /** Another server owns the document now (live/lease.ts): this session is closed and never saves again. */
  lost: boolean
}

/**
 * True when two reads of the document's other fields hold exactly the same values (`sameJson`),
 * `updatedAt` included: an access rule may read any of them, so a save that changed only
 * `updatedAt` is a change too. Not the form comparison of fieldsGuard.ts (`sameValue`): it treats
 * '' and null, or 1 and '1', as one value, and two documents with one id and timestamp as equal.
 */
function sameFields(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return sameJson(a, b)
}

/** What a reset replaced, for `resetFor` when the caller's save fails. */
type ResetUndo = {
  layout: Layout
  stored: unknown
  unsaved: { seq: number; ops: Operation[] }[]
  persistedSeq: number
  completedWrites: number
  dirty: boolean
}

/** How often `withCurrentDoc` runs a check while saves keep changing the document. */
const CURRENT_DOC_TRIES = 3
/** How often a session save reads the stored layout while outside saves keep changing it. */
const EXTERNAL_SYNC_TRIES = 3

const realTimers: SessionTimers = {
  now: () => Date.now(),
  // Unref'd: session timers never keep a process alive. The shutdown flush saves unsaved work.
  set: (fn, ms) => setTimeout(fn, ms).unref(),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** `context` key of the save hook's prop hook changes (`HOOK_CHANGES_CONTEXT` in plugin/hook.ts). */
const HOOK_CHANGES_KEY = 'builderHookChanges'
/** `context` flag of reads that need every locale (`ALL_LOCALES_CONTEXT` in plugin/hook.ts). */
const ALL_LOCALES_KEY = 'builderAllLocales'

/** Adds the row ids of the session's stored value to its own rows. */
function rememberRows(session: { target: SessionTarget; stored: unknown; ownRowIds: Set<string> }) {
  for (const id of codecOfTarget(session.target).rowIds?.(session.stored) ?? []) session.ownRowIds.add(id)
}

/** The answer of a session save that found nothing left to write. */
const SKIPPED = Symbol('skipped')
/** The answer of a session save whose layout the field already stores: nothing written. */
const UNCHANGED = Symbol('unchanged')
/**
 * The session save waits: a reset action owns the layout until its save or rollback finishes, or
 * a committed save's hook changes are not in the layout yet (`session.adopting`).
 */
const PAUSED = Symbol('paused')

/** How a session's field stores its layout. */
const codecOfTarget = (target: SessionTarget) => target.codec ?? JSON_CODEC

/** The prop hook changes the save hook recorded for the session's document (per document, see plugin/hook.ts). */
function hookChangesIn(context: Record<string, unknown>, target: SessionTarget): { input: Layout; output: Layout } | null {
  const entries = context[HOOK_CHANGES_KEY] as Record<string, unknown> | undefined
  const value = (entries && typeof entries === 'object' ? entries[writeKey(target.collection, target.id)] : undefined) as { input?: unknown; output?: unknown } | undefined
  if (!value || typeof value !== 'object' || !value.input || !value.output) return null
  return { input: value.input as Layout, output: value.output as Layout }
}

function errorKey(error: LayoutError): string {
  return `${error.blockId ?? ''}|${error.locale ?? ''}|${error.message}`
}

function statusOf(error: unknown): number {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' ? status : 500
}

/**
 * The `update` operations that bring the values the props' hooks changed in one save (`input` ->
 * `output`) into `current`. A prop someone changed since the save (its value in `current` is no
 * longer the `input` value) is left alone; the next save runs the hooks on it again.
 */
export function hookChangeOps(input: Layout, output: Layout, current: Layout): Operation[] {
  const before = indexLayout(input)
  const now = indexLayout(current)
  const after = indexLayout(output)
  const ops: Operation[] = []
  // Blocks the save removed (the publish clears a saved form's copy, "Edit fields here"): removed
  // here too, when nobody changed them since. Only the outermost: its children go with it.
  for (const [id, entry] of before) {
    if (after.has(id)) continue
    const parentId = entry.parentId
    if (parentId !== null && !after.has(parentId) && before.has(parentId)) continue
    const cur = now.get(id)?.block
    if (cur && sameJson(cur, entry.block)) ops.push({ type: 'remove', id })
  }
  for (const [id, entry] of after) {
    const was = before.get(id)?.block
    const cur = now.get(id)?.block
    if (!was || !cur) continue
    // The default locale's values, then each translation (hooks run per locale).
    const locales = new Set([...Object.keys(was.locales ?? {}), ...Object.keys(entry.block.locales ?? {})])
    for (const locale of [undefined, ...locales]) {
      const pick = (block: typeof was) => (locale === undefined ? block.props : block.locales?.[locale]) ?? {}
      const wasProps = pick(was)
      const outProps = pick(entry.block)
      const curProps = pick(cur)
      const props: Record<string, unknown> = {}
      const unset: string[] = []
      for (const key of new Set([...Object.keys(wasProps), ...Object.keys(outProps)])) {
        if (sameJson(wasProps[key], outProps[key]) || !sameJson(curProps[key], wasProps[key])) continue
        if (outProps[key] === undefined) unset.push(key)
        else props[key] = outProps[key]
      }
      if (Object.keys(props).length === 0 && unset.length === 0) continue
      ops.push({
        type: 'update',
        id,
        ...(Object.keys(props).length > 0 ? { props } : {}),
        ...(unset.length > 0 ? { unsetProps: unset } : {}),
        ...(locale !== undefined ? { locale } : {}),
      })
    }
  }
  return ops
}

/** The block a commit changed last, for the AI's awareness. */
function lastChangedId(ops: Operation[]): string | null {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]
    if (op.type === 'insert') return op.block.id
    if (op.type === 'move' || op.type === 'update') return op.id
  }
  return null
}

export function createSessionManager(options: SessionManagerOptions = {}): SessionManager {
  const timers = options.timers ?? realTimers
  const debounceMs = options.persistDebounceMs ?? 1000
  const maxWaitMs = options.persistMaxWaitMs ?? 5000
  const evictAfterMs = options.evictAfterMs ?? 60_000
  const aiIdleMs = options.aiIdleMs ?? 30_000
  const logSize = options.logSize ?? 500
  const retryDelays = options.retryDelaysMs?.length ? options.retryDelaysMs : [2000, 5000, 15_000, 30_000]
  const logger = options.logger ?? { error: (message: string, error?: unknown) => console.error(message, error) }
  const gate = options.gate ?? null

  const sessions = new Map<string, Session>()
  const loading = new Map<string, { promise: Promise<Session>; invalidate: () => void }>()
  const leases = createSessionLeases({ timers, logger, onLost: (key) => dropLost(key) })
  const mutex = createKeyedMutex()
  const resetMutex = createKeyedMutex()
  const activeActions = new Map<string, Promise<void>>()
  /**
   * The reset action (its `activeActions` entry) that runs the current save (`resetFor`'s `save`),
   * also in work that save started: it counts as that action's own only while that action runs.
   */
  const actionSave = new AsyncLocalStorage<Promise<void>>()
  let tokens = 0

  // ---- loading ----------------------------------------------------------

  const load = async (target: SessionTarget, store: LiveDocStore): Promise<Session> => {
    const key = channelKey(target.collection, target.id)
    const open = sessions.get(key)
    // A server that slept (a paused machine, a long stop) may have lost the document meanwhile.
    // When the database does not answer, the session goes on: its next save asks again.
    if (open && (await leases.confirm(key, 2 * LEASE_RENEW_MS).catch(() => true)) && sessions.get(key) === open) {
      open.store = store
      return open
    }
    let pending = loading.get(key)
    if (!pending) {
      let invalidated = false
      const promise = (async () => {
        for (;;) {
          while (activeActions.has(key)) await activeActions.get(key)
          // Before the read: another server that has the document open saved everything by then.
          await leases.take(key, store)
          invalidated = false
          // The session state is shared by everyone, so it is read without one user's field access.
          // Each request checks its own document access before it connects or commits.
          const doc = await store
            .findByID({
              collection: target.collection,
              id: target.id,
              depth: 0,
              draft: target.drafts,
              overrideAccess: true,
              // Every locale: the session holds the stored layout with its translations.
              context: { [ALL_LOCALES_KEY]: true },
            })
            .catch(async (error: unknown) => {
              await leases.release(key)
              throw error
            })
          // An action may have started and finished while this read was in flight.
          if (invalidated) continue
          const layout = codecOfTarget(target).decode(doc[target.field])
          const { [target.field]: _layout, ...rest } = doc
          const session: Session = {
            key,
            sessionId: globalThis.crypto.randomUUID().slice(0, 8),
            target,
            store,
            layout,
            doc: rest,
            seq: 0,
            log: [],
            knownBlocking: null,
            members: new Map(),
            user: null,
            persistedSeq: 0,
            completedWrites: 0,
            firstDirtyAt: null,
            persistTimer: null,
            persisting: null,
            failures: 0,
            saveError: null,
            evictTimer: null,
            externalPending: false,
            externalGen: 0,
            unsaved: [],
            stored: doc[target.field],
            ownRowIds: codecOfTarget(target).rowIds?.(doc[target.field]) ?? new Set(),
            writing: false,
            docRefresh: null,
            docGen: 0,
            docFailed: false,
            docVersion: 0,
            adopting: null,
            lost: false,
          }
          sessions.set(key, session)
          return session
        }
      })()
      pending = { promise, invalidate: () => { invalidated = true } }
      loading.set(key, pending)
      void promise.then(
        () => loading.delete(key),
        () => loading.delete(key),
      )
    }
    const session = await pending.promise
    session.store = store
    return session
  }

  // ---- delivery ---------------------------------------------------------

  const deliver = (session: Session, event: MultiplayerEvent, id?: string, except?: string) => {
    for (const [clientId, member] of session.members) {
      if (clientId === except || !member.send) continue
      try {
        member.send(event, id)
      } catch {
        // A closed stream must not stop the others.
      }
    }
  }

  const collaboratorsEvent = (session: Session): LiveCollaboratorsEvent => ({
    type: 'collaborators',
    collaborators: [...session.members.values()].map((m) => m.info),
  })

  const eventId = (session: Session) => `${session.sessionId}:${session.seq}`

  const savedEvent = (seq: number, info: SavedInfo = {}): LiveSavedEvent => ({
    type: 'saved',
    seq,
    at: new Date(timers.now()).toISOString(),
    ...(typeof info.updatedAt === 'string' ? { updatedAt: info.updatedAt } : {}),
    ...(typeof info.status === 'string' ? { status: info.status } : {}),
    ...(info.fields && info.fields.length > 0 ? { fields: [...info.fields] } : {}),
  })

  const sessionEvent = (session: Session, self: CollaboratorInfo, reset = false): LiveSessionEvent => ({
    type: 'session',
    sessionId: session.sessionId,
    seq: session.seq,
    layout: session.layout,
    collaborators: [...session.members.values()].map((m) => ({ ...m.info, awareness: m.awareness })),
    self,
    savedSeq: session.persistedSeq,
    ...(reset ? { reset: true } : {}),
  })

  // ---- persistence ------------------------------------------------------

  const dirty = (session: Session) => !session.lost && (session.seq > session.persistedSeq || session.externalPending)

  const cancelEvict = (session: Session) => {
    if (session.evictTimer === null) return
    timers.clear(session.evictTimer)
    session.evictTimer = null
  }

  const maybeEvict = (session: Session) => {
    if (session.lost || session.members.size > 0 || dirty(session) || session.persisting || activeActions.has(session.key) || session.evictTimer !== null) return
    session.evictTimer = timers.set(() => {
      session.evictTimer = null
      if (session.members.size > 0 || dirty(session) || session.persisting || activeActions.has(session.key)) return
      if (sessions.get(session.key) !== session) return
      sessions.delete(session.key)
      void leases.release(session.key)
    }, evictAfterMs)
  }

  /**
   * Another server owns the document: this session ends without a save, because a save would
   * overwrite that server's edits. The editors reconnect and get the current state.
   */
  const dropLost = (key: string) => {
    const session = sessions.get(key)
    if (!session) return
    const unsaved = dirty(session)
    session.lost = true
    sessions.delete(key)
    cancelEvict(session)
    if (session.persistTimer !== null) timers.clear(session.persistTimer)
    session.persistTimer = null
    logger.error(`[websiteBuilder] Another server took over ${key} while this one did not answer.${unsaved ? ' The edits it had not saved are lost.' : ''}`)
    for (const member of session.members.values()) {
      try {
        member.send?.({ type: 'error', error: OPEN_ELSEWHERE_MESSAGE } as unknown as MultiplayerEvent)
        member.close?.()
      } catch {
        // Already closed.
      }
    }
    session.members.clear()
  }

  const schedulePersist = (session: Session) => {
    if (session.persistTimer !== null) timers.clear(session.persistTimer)
    const firstDirtyAt = session.firstDirtyAt ?? timers.now()
    const wait = Math.max(0, Math.min(debounceMs, firstDirtyAt + maxWaitMs - timers.now()))
    session.persistTimer = timers.set(() => {
      session.persistTimer = null
      void persist(session)
    }, wait)
  }

  /** The next try after a failed save, with backoff. */
  const scheduleRetry = (session: Session) => {
    if (session.persistTimer !== null) timers.clear(session.persistTimer)
    const wait = retryDelays[Math.min(session.failures, retryDelays.length) - 1] ?? retryDelays[0]
    session.persistTimer = timers.set(() => {
      session.persistTimer = null
      void persist(session)
    }, wait)
  }

  /** A save that worked, or a save outside the session that holds every commit: the error is over. */
  const clearFailure = (session: Session) => {
    session.failures = 0
    session.saveError = null
  }

  const persist = (session: Session): Promise<void> => {
    if (session.persisting) return session.persisting
    if (activeActions.has(session.key)) return Promise.resolve()
    if (!dirty(session)) {
      session.firstDirtyAt = null
      maybeEvict(session)
      return Promise.resolve()
    }
    const { target } = session
    session.firstDirtyAt = null
    // The save hook records here what the props' hooks changed (plugin/hook.ts). The Local API
    // without `req` uses this object as the request context.
    const context: Record<string, unknown> = { builderSession: true }
    const codec = codecOfTarget(target)
    let seq = session.seq
    /** The layout the save sent. */
    let sent = session.layout
    /**
     * A Payload blocks field whose stored value differs from what the save sent (Payload's hooks
     * changed values or blocks): the session took the stored value as its base.
     */
    let rebased = false
    /** The save itself. Reads the layout only now: with the gate, after every save before it committed. */
    const save = async (req?: object) => {
      if (activeActions.has(session.key)) return PAUSED
      // A save outside the session changed the stored value meanwhile: take it first. A newer outside
      // save during the read leaves it pending: read again, never write on the older base.
      for (let tries = 0; session.externalPending; tries++) {
        if (tries === EXTERNAL_SYNC_TRIES) throw Object.assign(new Error('The stored layout kept changing during the save.'), { status: 409 })
        await syncExternal(session)
        if (activeActions.has(session.key)) return PAUSED
      }
      // The stored document holds hook changes the layout does not have yet: never write over them.
      // Not waited for here: the session lock they need may wait for this write gate.
      if (session.adopting) return PAUSED
      // A save outside the session stored this layout while this one waited (Publish): nothing to write.
      if (!dirty(session)) return SKIPPED
      seq = session.seq
      const layout = session.layout
      sent = layout
      const problems = codec.problems(layout)
      if (problems.length > 0) throw Object.assign(new Error(problems.join(' ')), { status: 422 })
      // The layout as the field would store it equals the stored value (a commit set a value it
      // already had, or later commits undid it): no write, so no new draft version. Read now,
      // inside the gate: the session's copy can be older than a save outside the session.
      const current = (await readStored(session))[target.field]
      if (activeActions.has(session.key)) return PAUSED
      if (codec.isStored ? codec.isStored(layout, current) : sameJson(codec.encode(layout, current), current)) return UNCHANGED
      // The last question before the write: is the document still this server's?
      if (!(await leases.confirm(session.key))) return PAUSED
      session.writing = true
      try {
        return await write(layout, req)
      } finally {
        session.writing = false
      }
    }
    const write = async (layout: Layout, req?: object) => {
      const saved = await session.store.update({
        collection: target.collection,
        id: target.id,
        data: { [target.field]: codec.encode(layout, session.stored) },
        depth: 0,
        draft: target.drafts,
        ...(target.drafts && target.autosave ? { autosave: true } : {}),
        context,
        user: session.user,
        overrideAccess: false,
        // Never blocked by Payload's document lock; the save hook keeps the lock (fieldsGuard.ts).
        overrideLock: true,
        // The same request as the gate's hold: the update joins it.
        ...(req ? { req } : {}),
      })
      session.completedWrites += 1
      if (codec.kind === 'payload-blocks') {
        // Still holding the gate, so no other save lands in between. What Payload's hooks stored
        // (other values, added, removed or moved blocks) becomes the session's base, with the
        // commits made during the save on top. The read also gives the other fields.
        const doc = await refreshDoc(session)
        const before = session.stored
        session.stored = doc[target.field]
        rememberRows(session)
        if (!sameValue(codec.encode(sent, before), doc[target.field])) {
          await rebaseOn(session, doc, seq)
          rebased = true
        }
      } else {
        // The collection's hooks may change other fields in this save too: read them again.
        refreshDoc(session)
      }
      return saved
    }
    const run = (async () => {
      try {
        const req = {}
        const saved = gate ? await gate.run(writeKey(target.collection, target.id), req, () => save(req)) : await save()
        if (saved === PAUSED) return
        if (saved === SKIPPED) {
          clearFailure(session)
          return
        }
        if (saved === UNCHANGED) {
          // Saved as far as anyone can tell: the stored value already is this layout.
          session.persistedSeq = Math.max(session.persistedSeq, seq)
          session.unsaved = session.unsaved.filter((entry) => entry.seq > session.persistedSeq)
          clearFailure(session)
          deliver(session, savedEvent(seq))
          return
        }
        session.persistedSeq = Math.max(session.persistedSeq, seq)
        session.unsaved = session.unsaved.filter((entry) => entry.seq > session.persistedSeq)
        clearFailure(session)
        const info = { updatedAt: saved?.updatedAt, status: saved?._status }
        deliver(session, savedEvent(rebased ? session.persistedSeq : seq, info))
        const changes = hookChangesIn(context, target)
        if (changes) queueAdopt(session, { ...changes, seq }, info)
      } catch (error) {
        session.failures += 1
        // No permission does not fix itself: wait for the next commit or a manual retry.
        const status = statusOf(error)
        session.saveError = {
          type: 'saveFailed',
          at: new Date(timers.now()).toISOString(),
          message: payloadErrorMessage(error, target.field) || 'The draft could not be saved.',
          retrying: status !== 401 && status !== 403,
        }
        logger.error(`[websiteBuilder] Could not save the live session of ${session.key} (try ${session.failures}).`, error)
        deliver(session, session.saveError)
      }
    })()
    const done = run.then(() => {
      session.persisting = null
      if (dirty(session) && !activeActions.has(session.key)) {
        const adopting = session.adopting
        if (session.failures === 0 && adopting) {
          // Saves again once the hook changes are in the layout.
          void adopting.then(() => markDirty(session))
        } else if (session.failures === 0) {
          // Commits arrived during the save.
          session.firstDirtyAt ??= timers.now()
          schedulePersist(session)
        } else if (session.saveError?.retrying) {
          scheduleRetry(session)
        }
      }
      maybeEvict(session)
    })
    session.persisting = done
    return done
  }

  // ---- saves outside the session ------------------------------------------

  /** The stored document, every value (the session holds values some editors may not read). */
  const readStored = (session: Session) =>
    session.store.findByID({
      collection: session.target.collection,
      id: session.target.id,
      depth: 0,
      draft: session.target.drafts,
      overrideAccess: true,
      context: { [ALL_LOCALES_KEY]: true },
    })

  /**
   * The document's other fields from a stored document, unless a newer read already set them.
   * `docVersion` counts changes of their values: only a read that finds every value exactly as it
   * was (`updatedAt` included) leaves a check that ran meanwhile valid.
   */
  const setDoc = (session: Session, doc: Record<string, unknown>, gen: number) => {
    if (gen !== session.docGen) return
    const { [session.target.field]: _layout, ...rest } = doc
    if (!sameFields(session.doc, rest)) session.docVersion += 1
    session.doc = rest
    session.docFailed = false
  }

  /**
   * Reads the stored document again after a committed save (a region, the settings drawer, REST,
   * the session's own save): its other fields may change who may read what. No gate, no lock: a
   * plain read, so it can run while a save holds the gate or a commit holds the lock. A failed read
   * marks the fields as untrusted (`docFailed`) until a newer read works.
   */
  const refreshDoc = (session: Session): Promise<Record<string, unknown>> => {
    const gen = ++session.docGen
    const stored = readStored(session)
    const read: Promise<void> = stored
      .then(
        (doc) => setDoc(session, doc, gen),
        (error: unknown) => {
          if (gen !== session.docGen) return
          session.docFailed = true
          logger.error(`[websiteBuilder] Could not read ${session.key} again after a save.`, error)
        },
      )
      .finally(() => {
        if (session.docRefresh === read) session.docRefresh = null
      })
    session.docRefresh = read
    return stored
  }

  /**
   * The session's doc once the reads after committed saves are done. After a failed read it reads
   * once more; when that fails too, it throws.
   */
  const freshDoc = async (session: Session) => {
    for (let retried = false; ; retried = true) {
      while (session.docRefresh) await session.docRefresh
      if (!session.docFailed) return session.doc
      if (retried) throw new Error(`The document ${session.key} could not be read after a save.`)
      refreshDoc(session)
    }
  }

  /**
   * `check` on the doc as stored when it returns: the reads of saves that committed meanwhile are
   * awaited, and when they changed a value the check runs again (at most CURRENT_DOC_TRIES times).
   */
  const withCurrent = async <T>(session: Session, check: (doc: Record<string, unknown>) => Promise<T>): Promise<T> => {
    for (let i = 0; i < CURRENT_DOC_TRIES; i++) {
      const doc = await freshDoc(session)
      const version = session.docVersion
      const value = await check(doc)
      await freshDoc(session)
      if (session.docVersion === version) return value
    }
    throw new Error(`The document ${session.key} kept changing during an access check.`)
  }

  /**
   * Makes a stored document the session's base: its layout as stored, then the session's unsaved
   * commits on top (each operation that still applies). Every editor gets the new state; the
   * session id stays, so editors rebase their unsent changes instead of dropping them.
   * `savedSeq`: the session's own save that stored this document (its commits up to that seq are
   * in it). `outside`: a read for saves outside the session, with the session id and `externalGen`
   * from when it started. Throws when the stored value cannot be read as a layout. The document's
   * other fields come from the read every committed save starts (`refreshDoc`), not from here.
   */
  const rebaseOn = async (session: Session, doc: Record<string, unknown>, savedSeq?: number, outside?: { sessionId: string; gen: number }) => {
    const { target } = session
    const base = codecOfTarget(target).decode(doc[target.field])
    await mutex.run(session.key, async () => {
      if (sessions.get(session.key) !== session) return
      // Outside reads wait for the action's outcome. A read from before a reset, or from before a
      // newer outside save, is repeated: it never takes that save's place.
      if (outside && (activeActions.has(session.key) || session.sessionId !== outside.sessionId || session.externalGen !== outside.gen)) {
        session.externalPending = true
        markDirty(session)
        return
      }
      if (outside) session.externalPending = false
      session.stored = doc[target.field]
      rememberRows(session)
      if (savedSeq !== undefined) session.persistedSeq = Math.max(session.persistedSeq, savedSeq)
      let layout = base
      const pending: { seq: number; ops: Operation[] }[] = []
      for (const entry of session.unsaved) {
        if (entry.seq <= session.persistedSeq) continue
        const ops: Operation[] = []
        for (const op of entry.ops) {
          const result = resolveOperations(layout, [op])
          if (!result.ok) continue
          layout = result.layout
          ops.push(...result.ops)
        }
        if (ops.length > 0) pending.push({ seq: entry.seq, ops })
      }
      session.unsaved = pending
      session.layout = layout
      session.seq += 1
      session.knownBlocking = null
      // The commit log no longer leads to this state: a reconnect gets a fresh session.
      session.log = []
      if (pending.length === 0) session.persistedSeq = session.seq
      else markDirty(session)
      for (const member of session.members.values()) {
        if (!member.send) continue
        try {
          member.send(sessionEvent(session, member.info), eventId(session))
        } catch {
          // A closed stream must not stop the others.
        }
      }
    })
  }

  /**
   * Takes a stored layout that a save outside the session wrote (a Payload blocks field: the Edit
   * view, REST and the Local API write the field itself).
   */
  const syncExternal = async (session: Session) => {
    if (activeActions.has(session.key)) return
    const outside = { sessionId: session.sessionId, gen: session.externalGen }
    try {
      await rebaseOn(session, await readStored(session), undefined, outside)
    } catch (error) {
      session.externalPending = true
      throw error
    }
  }

  // ---- hook changes ------------------------------------------------------

  /**
   * Applies what the props' hooks changed in a save as one commit of FIELD_HOOKS_ACTOR, through
   * the mutex like every commit. When nothing was committed since the save, the document already
   * holds the result, so the commit counts as saved (no second save, no "Changed" status).
   */
  const adopt = (session: Session, changes: SavedHookChanges, info: SavedInfo = {}) => {
    if (sessions.get(session.key) !== session) return
    const ops = hookChangeOps(changes.input, changes.output, session.layout)
    if (ops.length === 0) return
    const resolved = resolveOperations(session.layout, ops)
    if (!resolved.ok) return
    // Another session's seq says nothing about this one: its changes are saved again.
    const sameSession = changes.sessionId === undefined || changes.sessionId === session.sessionId
    const clean = sameSession && session.seq === changes.seq && session.persistedSeq >= changes.seq
    session.layout = resolved.layout
    session.seq += 1
    session.knownBlocking = null
    const event: LiveCommitEvent = { type: 'commit', seq: session.seq, ops: resolved.ops, actor: FIELD_HOOKS_ACTOR, at: new Date(timers.now()).toISOString() }
    session.log.push(event)
    if (session.log.length > logSize) session.log.splice(0, session.log.length - logSize)
    deliver(session, event, eventId(session))
    if (clean) {
      session.persistedSeq = session.seq
      deliver(session, savedEvent(session.seq, info))
    } else {
      session.unsaved.push({ seq: session.seq, ops: resolved.ops })
      markDirty(session)
    }
  }

  /**
   * Queues `adopt` behind the commits in flight. Never awaited by a save. A reset waits for it
   * (`session.adopting`): the changes belong to the state the reset replaces.
   */
  const queueAdopt = (session: Session, changes: SavedHookChanges, info?: SavedInfo) => {
    const queued: Promise<void> = mutex
      .run(session.key, async () => {
        // Under the mutex: the next task finds no adoption queued before it.
        if (session.adopting === queued) session.adopting = null
        adopt(session, changes, info)
      })
      .catch((error: unknown) => {
        logger.error(`[websiteBuilder] Could not apply the field hook changes of ${session.key}.`, error)
      })
    session.adopting = queued
  }

  const markDirty = (session: Session) => {
    session.firstDirtyAt ??= timers.now()
    // A save in flight reschedules itself when it ends. While saves fail, the backoff timer stays:
    // new commits do not hammer a broken database.
    if (session.persisting || activeActions.has(session.key)) return
    if (session.failures > 0 && session.persistTimer !== null) return
    schedulePersist(session)
  }

  // ---- reset (Revert, Restore) ---------------------------------------------

  /**
   * Changes an open session's state as a whole (`change`), then sends every editor a fresh
   * `session` event with `reset: true` and a new session id: commits made on the old state can no
   * longer be replayed or rebased. A save in flight must not land after the caller's save of the
   * new layout: it is awaited outside the mutex (a save may need the mutex itself, it takes a save
   * from outside first). So are the queued hook changes of saves that committed before: the state
   * the reset replaces (and puts back when the action fails) holds them. `change` also gets the
   * session's state from before anything here changed it (`prior.dirty`: it had unsaved commits).
   * False when no session is open.
   */
  const replaceState = async (key: string, change: (session: Session, prior: { dirty: boolean }) => void): Promise<boolean> => {
    for (;;) {
      // A load holds the mutex while it waits for this action. It will read the final document.
      const open = sessions.get(key)
      if (!open) return false
      const running = open.persisting ?? open.adopting
      if (running) {
        await running
        continue
      }
      const done = await mutex.run(key, async () => {
        const session = sessions.get(key)
        if (!session) return false
        // A save started, or hook changes were queued, while this waited for the mutex: wait for
        // them outside, then try again.
        if (session.persisting || session.adopting) return null
        // Before the seq below moves on (that alone would make the session look unsaved).
        const prior = { dirty: dirty(session) }
        if (session.persistTimer !== null) timers.clear(session.persistTimer)
        session.persistTimer = null
        session.firstDirtyAt = null
        clearFailure(session)
        session.sessionId = globalThis.crypto.randomUUID().slice(0, 8)
        session.seq += 1
        session.log = []
        session.knownBlocking = null
        change(session, prior)
        for (const member of session.members.values()) {
          if (!member.send) continue
          try {
            member.send(sessionEvent(session, member.info, true), eventId(session))
          } catch {
            // A closed stream must not stop the others.
          }
        }
        return true
      })
      if (done !== null) return done
    }
  }

  /** A new layout that the caller saves next (Revert, Restore): no unsaved commits. */
  const resetTo = (session: Session, layout: Layout, stored: unknown) => {
    session.layout = codecOfTarget(session.target).kind === 'json' ? normalizeLayout(layout) : layout
    session.unsaved = []
    // The value the caller stores next: what the next save builds on.
    if (stored !== undefined) {
      session.stored = stored
      rememberRows(session)
    }
    session.persistedSeq = session.seq
  }

  /**
   * The state before a reset whose save failed: its layout, stored value and unsaved commits, still
   * unsaved (the next save stores them), never counted as saved.
   */
  const putBack = (session: Session, undo: ResetUndo) => {
    // A guarded outside save may have stored the reset layout before the action failed.
    const needsSave = undo.dirty || session.completedWrites > undo.completedWrites || session.externalPending
    session.layout = undo.layout
    session.stored = undo.stored
    session.unsaved = undo.unsaved
    session.persistedSeq = needsSave ? undo.persistedSeq : session.seq
    if (needsSave) markDirty(session)
  }

  const resetAction = <T>(key: string, change: (action: Promise<void>) => Promise<T>): Promise<T> => resetMutex.run(key, async () => {
    let resume!: () => void
    const action = new Promise<void>((resolve) => { resume = resolve })
    activeActions.set(key, action)
    loading.get(key)?.invalidate()
    try {
      return await change(action)
    } finally {
      activeActions.delete(key)
      resume()
      const session = sessions.get(key)
      if (session) {
        if (dirty(session)) markDirty(session)
        else maybeEvict(session)
      }
    }
  })

  // ---- AI collaborators -------------------------------------------------

  const touchAi = (session: Session, actor: LiveActor, changedId: string | null) => {
    const clientId = `ai:${actor.id}`
    let member = session.members.get(clientId)
    if (!member) {
      member = {
        token: ++tokens,
        owner: actor.id,
        info: { clientId, userId: actor.id, name: actor.label, type: 'ai', color: collaboratorColor(actor.id) },
        awareness: null,
        send: null,
      }
      session.members.set(clientId, member)
      deliver(session, collaboratorsEvent(session))
    }
    if (member.aiTimer !== undefined) timers.clear(member.aiTimer)
    const self = member
    member.aiTimer = timers.set(() => {
      if (session.members.get(clientId) !== self) return
      session.members.delete(clientId)
      deliver(session, collaboratorsEvent(session))
      maybeEvict(session)
    }, aiIdleMs)
    return () => {
      if (changedId === null) return
      self.awareness = { selectedId: changedId, hoveredId: null, cursor: null, canvasWidth: null }
      deliver(session, { type: 'awareness', clientId, awareness: self.awareness } satisfies LiveAwarenessEvent)
    }
  }

  // ---- public API -------------------------------------------------------

  /** Applies one batch to an open session, or refuses it. */
  const commitTo = async (session: Session, args: CommitArgs, blocks: BlockDefinition[]): Promise<CommitResult> => {
    const { user, actor, clientId, batchId, baseSeq } = args
    const reject = (status: number, error: string, errors?: LayoutError[]): CommitResult => ({
      ok: false,
      status,
      error,
      seq: session.seq,
      ...(errors ? { errors } : {}),
    })

    if (baseSeq !== undefined && (!Number.isInteger(baseSeq) || baseSeq > session.seq)) {
      return reject(409, 'The editing session restarted. Reload the document.')
    }
    let ops: unknown[]
    if (typeof args.ops === 'function') {
      const built = args.ops(session.layout)
      if (typeof built === 'string') return reject(400, built)
      ops = built
    } else {
      ops = args.ops
    }
    let resolved = resolveOperations(session.layout, ops, blocks, args.localization)
    if (!resolved.ok) {
      return reject(409, resolved.error)
    }
    // The field's own rules for what it stores (copied rows of a Payload blocks field get new
    // ids). Editors get these operations, so every copy of the layout matches.
    const prepared = codecOfTarget(session.target).prepare?.(session.layout, resolved.ops, session.ownRowIds)
    if (prepared && prepared !== resolved.ops) {
      resolved = resolveOperations(session.layout, prepared, blocks, args.localization)
      if (!resolved.ok) {
        return reject(409, resolved.error)
      }
    }
    if (args.contentOnly) {
      const problem = contentModeProblem(session.layout, resolved.layout, blocks)
      if (problem) {
        return reject(403, problem)
      }
    }
    if (args.access) {
      // No other commit runs meanwhile (mutex), and hook changes queue behind this one. The
      // document's other fields as stored now: a save that commits during the check runs it again.
      const access = args.access
      const { layout: before } = session
      const after = resolved.layout
      const changes = resolved.ops
      let denied: string | null
      try {
        denied = await withCurrent(session, (doc) => access({ before, after, ops: changes, doc }))
      } catch (error) {
        logger.error(`[websiteBuilder] Could not check access for a commit to ${session.key}.`, error)
        return reject(503, 'The document could not be checked. Try again.')
      }
      if (denied) {
        return reject(403, denied)
      }
    }
    // Lost while the checks ran.
    if (session.lost) return reject(503, OPEN_ELSEWHERE_MESSAGE)
    // What the field cannot store is refused, never saved in part (a Payload blocks field).
    const storageProblems = codecOfTarget(session.target).problems(resolved.layout)
    if (storageProblems.length > 0) {
      return reject(422, storageProblems.join(' '))
    }
    const validateOptions = { localization: args.localization ?? null }
    session.knownBlocking ??= new Set(splitLayoutErrors(validateLayout(session.layout, blocks, validateOptions)).blocking.map(errorKey))
    const known = session.knownBlocking
    const { blocking, warnings } = splitLayoutErrors(validateLayout(resolved.layout, blocks, validateOptions))
    const added = blocking.filter((e) => !known.has(errorKey(e)))
    if (added.length > 0) {
      return reject(400, 'The resulting layout is invalid. Nothing was applied.', added)
    }

    session.layout = resolved.layout
    session.seq += 1
    session.knownBlocking = new Set(blocking.map(errorKey))
    session.user = user
    const event: LiveCommitEvent = {
      type: 'commit',
      seq: session.seq,
      ops: resolved.ops,
      actor,
      ...(clientId ? { clientId } : {}),
      ...(batchId ? { batchId } : {}),
      at: new Date(timers.now()).toISOString(),
    }
    session.log.push(event)
    if (session.log.length > logSize) session.log.splice(0, session.log.length - logSize)
    session.unsaved.push({ seq: session.seq, ops: resolved.ops })

    const afterCommit = actor.type === 'ai' ? touchAi(session, actor, lastChangedId(resolved.ops)) : null
    deliver(session, event, eventId(session))
    afterCommit?.()
    markDirty(session)
    return { ok: true, seq: session.seq, sessionId: session.sessionId, layout: session.layout, ops: resolved.ops, warnings }
  }

  return {
    async connect(args) {
      const { target, store, clientId, user, after, send, close } = args
      const session = await mutex.run(channelKey(target.collection, target.id), () => load(target, store))
      // Everything below is synchronous, so no commit lands between the snapshot and the join.
      cancelEvict(session)
      const owner = actorFromUser(user).id
      const userId = String((user as { id?: unknown } | null | undefined)?.id ?? owner)
      const info: CollaboratorInfo = { clientId, userId, name: collaboratorName(user), type: 'user', color: collaboratorColor(owner) }
      const token = ++tokens
      // The same tab reconnecting (or a stream nobody closed): the new connection replaces the old.
      const previous = session.members.get(clientId)
      session.members.set(clientId, { token, owner, info, awareness: null, send, ...(close ? { close } : {}) })
      if (previous?.close) {
        try {
          previous.close()
        } catch {
          // Already closed.
        }
      }

      const firstLogged = session.log[0]?.seq ?? session.seq + 1
      // A Payload blocks field never replays old commits: they may hold values that are gone now
      // and that this user may not read. The reconnect gets the current state instead.
      const replayed =
        codecOfTarget(target).kind === 'json' &&
        after !== undefined &&
        Number.isInteger(after.seq) &&
        (after.sessionId === undefined || after.sessionId === session.sessionId) &&
        after.seq <= session.seq &&
        after.seq >= firstLogged - 1

      if (replayed) {
        for (const commit of session.log) {
          if (commit.seq > after.seq) send(commit, `${session.sessionId}:${commit.seq}`)
        }
        send(collaboratorsEvent(session))
        for (const [otherId, member] of session.members) {
          if (otherId !== clientId && member.awareness) send({ type: 'awareness', clientId: otherId, awareness: member.awareness })
        }
      } else {
        send(sessionEvent(session, info), eventId(session))
      }
      if (session.saveError) send(session.saveError)
      deliver(session, collaboratorsEvent(session), undefined, clientId)

      return {
        self: info,
        sessionId: session.sessionId,
        replayed,
        leave() {
          if (session.members.get(clientId)?.token !== token) return
          session.members.delete(clientId)
          deliver(session, collaboratorsEvent(session))
          maybeEvict(session)
        },
      }
    },

    async commit(args) {
      const { target, store } = args
      // A Payload blocks field checks against its own block types (a form's field blocks).
      const blocks = (target.codec?.blocks as BlockDefinition[] | undefined) ?? args.blocks
      return mutex.run(channelKey(target.collection, target.id), async (): Promise<CommitResult> => {
        let session: Session
        try {
          session = await load(target, store)
        } catch (error) {
          return { ok: false, status: statusOf(error), error: error instanceof Error ? error.message : String(error), seq: 0 }
        }
        cancelEvict(session)
        // Every way out puts the eviction back (it does nothing while someone is here or a save waits).
        try {
          return await commitTo(session, args, blocks)
        } finally {
          maybeEvict(session)
        }
      })
    },

    awareness(collection, id, clientId, value, owner) {
      const session = sessions.get(channelKey(collection, id))
      const member = session?.members.get(clientId)
      if (!session || !member || !member.send) return false
      if (owner !== undefined && member.owner !== owner) return false
      const awareness = sanitizeAwareness(value)
      if (!awareness) return false
      member.awareness = awareness
      deliver(session, { type: 'awareness', clientId, awareness }, undefined, clientId)
      return true
    },

    disconnect(collection, id, clientId, owner) {
      const session = sessions.get(channelKey(collection, id))
      const member = session?.members.get(clientId)
      if (!session || !member || !member.send) return false
      if (owner !== undefined && member.owner !== owner) return false
      session.members.delete(clientId)
      try {
        member.close?.()
      } catch {
        // Already closed.
      }
      deliver(session, collaboratorsEvent(session))
      maybeEvict(session)
      return true
    },

    peek(collection, id) {
      const key = channelKey(collection, id)
      const session = sessions.get(key)
      if (!session) return null
      const action = activeActions.get(key)
      const resetting = action !== undefined && actionSave.getStore() !== action
      return {
        sessionId: session.sessionId,
        seq: session.seq,
        layout: session.layout,
        doc: session.doc,
        ...(resetting ? { resetting: true as const } : {}),
        ...(session.adopting ? { adopting: true as const } : {}),
      }
    },

    markSaved(collection, id, seq, info = {}) {
      const session = sessions.get(channelKey(collection, id))
      if (!session) return
      session.completedWrites += 1
      // A committed save from outside: its other fields are read again.
      refreshDoc(session)
      // A session save that is writing may finish after this save and store an older layout as the
      // newest version. Then the session must save again, so it stays dirty. Editors still hear
      // of the save (its time, its status and the other fields it changed), with the seq already
      // saved. A session save that only waits for the gate checks again when it gets it.
      // A save that read an earlier session (before a reset, or before the session closed and opened
      // again) holds none of this session's commits: its seq says nothing about them.
      const earlier = info.sessionId !== undefined && info.sessionId !== session.sessionId
      if (earlier || (session.persisting && session.writing)) {
        deliver(session, savedEvent(session.persistedSeq, info))
        return
      }
      session.persistedSeq = Math.max(session.persistedSeq, seq)
      deliver(session, savedEvent(Math.min(seq, session.seq), info))
      if (dirty(session)) return
      clearFailure(session)
      if (session.persistTimer !== null) timers.clear(session.persistTimer)
      session.persistTimer = null
      session.firstDirtyAt = null
      maybeEvict(session)
    },

    adoptSaved(collection, id, changes) {
      const session = sessions.get(channelKey(collection, id))
      if (session) queueAdopt(session, changes)
    },

    externalSaved(collection, id, info) {
      const session = sessions.get(channelKey(collection, id))
      if (!session) return
      session.completedWrites += 1
      // Every committed save from outside, also one that left the layout alone (a region, the
      // settings drawer, REST): its other fields may change who may read what.
      refreshDoc(session)
      deliver(session, savedEvent(session.persistedSeq, info))
      if (!info.layoutChanged) return
      session.externalGen += 1
      session.externalPending = true
      if (activeActions.has(session.key)) return
      // Now, so open editors see the change at once (the next save takes it too, see `persist`).
      const take = () => (session.externalPending ? syncExternal(session) : Promise.resolve())
      void (gate ? gate.run(writeKey(collection, id), {}, take) : take()).catch((error: unknown) => {
        session.externalPending = true
        markDirty(session)
        logger.error(`[websiteBuilder] Could not take the saved layout of ${session.key} into the live session.`, error)
      })
    },

    async currentDoc(collection, id) {
      const session = sessions.get(channelKey(collection, id))
      return session ? freshDoc(session) : null
    },

    async withCurrentDoc(collection, id, check) {
      const session = sessions.get(channelKey(collection, id))
      return session ? { value: await withCurrent(session, check) } : null
    },

    broadcast(collection, id, event) {
      const session = sessions.get(channelKey(collection, id))
      if (!session) return false
      deliver(session, event)
      return true
    },

    reset(collection, id, layout, stored) {
      const key = channelKey(collection, id)
      return resetAction(key, () => replaceState(key, (session) => resetTo(session, layout, stored)))
    },

    async resetFor(collection, id, layout, stored, save) {
      const key = channelKey(collection, id)
      return resetAction(key, async (action) => {
        // A save that holds the write gate now started before this action: its commit and its hook
        // changes belong to the state the reset replaces, and puts back when `save` fails. The gate
        // is only passed, never held across `save`. Guarded saves that come after are refused.
        if (gate) await gate.run(writeKey(collection, id), {}, async () => {})
        // Another server's editors would go on with the old layout and save it back.
        if (!(await leases.confirm(key).catch(() => true))) throw openElsewhere()
        let before: ResetUndo | null = null
        await replaceState(key, (session, prior) => {
          before = {
            layout: session.layout,
            stored: session.stored,
            unsaved: session.unsaved,
            persistedSeq: session.persistedSeq,
            completedWrites: session.completedWrites,
            dirty: prior.dirty,
          }
          resetTo(session, layout, stored)
        })
        try {
          // Its own updates may store the reset layout; other guarded saves are refused.
          return await actionSave.run(action, save)
        } catch (error) {
          // Set inside the reset (a closure): no open session leaves it null.
          const undo = before as ResetUndo | null
          if (undo) await replaceState(key, (session) => putBack(session, undo))
          throw error
        }
      })
    },

    async flush(collection, id) {
      const key = channelKey(collection, id)
      for (;;) {
        while (activeActions.has(key)) await activeActions.get(key)
        const session = sessions.get(key)
        if (!session) return { ok: true }
        // Publish stores what this session holds: never when another server has newer edits.
        if (!(await leases.confirm(key).catch(() => true))) return { ok: false, error: OPEN_ELSEWHERE_MESSAGE }
        // Hook changes of a committed save first (outside every lock): the layout must hold them
        // before it is saved or published.
        if (session.adopting) {
          await session.adopting
          continue
        }
        if (session.persisting) await session.persisting
        if (activeActions.has(key) || session.adopting) continue
        const save = async () => {
          if (session.persistTimer !== null) timers.clear(session.persistTimer)
          session.persistTimer = null
          // A manual save counts as one more try for the backoff.
          await persist(session)
        }
        await save()
        if (activeActions.has(key) || session.adopting) continue
        // A save that started before the last commits leaves them dirty: save once more.
        if (dirty(session) && session.failures === 0) await save()
        if (session.lost) return { ok: false, error: OPEN_ELSEWHERE_MESSAGE }
        if (activeActions.has(key) || session.adopting) continue
        if (!dirty(session)) return { ok: true }
        return { ok: false, error: session.saveError?.message ?? 'The draft could not be saved.' }
      }
    },

    async flushAll() {
      while (activeActions.size > 0) await Promise.all(activeActions.values())
      await Promise.all([...sessions.values()].map((s) => this.flush(s.target.collection, s.target.id)))
    },

    async stop() {
      await this.flushAll()
      await leases.releaseAll()
    },

    leases: () => leases.size(),

    unsaved: () => [...sessions.values()].filter(dirty).length,

    size: () => sessions.size,
  }
}
