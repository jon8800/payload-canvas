// The contract of the document sessions (session.ts).

import type { BlockDefinition, Layout, LocaleSettings, Operation } from '../core/types'
import type { LayoutError } from '../core/validate'
import type { LiveDocStore } from './apply'
import type { LayoutCodec } from './storage'
import type { CollaboratorInfo, LiveActor, LiveFlushResponse, MultiplayerEvent } from './types'
import type { WriteGate } from './writeGate'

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
