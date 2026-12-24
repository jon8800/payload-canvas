'use client'

// The open document as the top bar shows it, and the actions on it: publish, unpublish, revert,
// rename and the settings drawer. The server loads the first state (the builder view); after that
// the live stream's `saved` and `published` events keep it current for every editor.

import { toast } from '@payloadcms/ui'

import type { BuilderClientConfig } from '../../../core/types'
import type {
  BuilderDocMeta,
  DocStatus,
  LiveFlushResponse,
  LiveAccessResponse,
  LivePublishedEvent,
  LiveSavedEvent,
  PublishAction,
  PublishResponse,
} from '../../../live/types'
import { createValueStore, type ValueStore } from '../valueStore'
import type { PublishFailure } from './problems'
import type { SettingsFocus } from './settingsFocus'

export type DocumentBusy = PublishAction | 'rename' | null

/** Payload's document screens the builder opens in a drawer. */
export type DocumentScreen = 'versions' | 'api'

export type DocumentController = {
  meta: ValueStore<BuilderDocMeta>
  /** The action this editor is running. */
  busy: ValueStore<DocumentBusy>
  /** Set to the current time to open the settings drawer. */
  settingsRequest: ValueStore<number>
  /**
   * Opens the document's settings drawer (title, slug, SEO, a template's collection, …). With
   * `focus`, the drawer opens the tabs that hold that field and focuses it.
   */
  openSettings: (focus?: SettingsFocus) => void
  /** The field the drawer opens at, set by `openSettings`. */
  settingsFocus: ValueStore<SettingsFocus | null>
  /** True while the settings drawer is open: its saves (autosave too) reload the header. */
  settingsOpen: ValueStore<boolean>
  /**
   * The settings drawer opens (`true`) or closes: takes or gives back Payload's document lock, so
   * a second person in the drawer gets Payload's "Document locked" dialog. Never throws.
   */
  settingsLock: (take: boolean) => Promise<void>
  /** The last request to open Payload's Versions or API screen in a drawer. */
  screenRequest: ValueStore<{ screen: DocumentScreen; at: number } | null>
  openScreen: (screen: DocumentScreen) => void
  /** Loads the header data again. */
  refresh: () => Promise<void>
  /** Loads the user's prop access again (`meta.fieldAccess`), after edits to blocks with access rules. */
  refreshAccess: () => Promise<void>
  /** Saves one top-level field of the document (a section's category, the `meta` group). Resolves true on success. */
  saveField: (name: string, value: unknown, locale?: string | null) => Promise<boolean>
  /** Publish, unpublish or revert to the published version. Resolves true on success. */
  run: (action: Exclude<PublishAction, 'restore'>) => Promise<boolean>
  /**
   * Restores an older version: it becomes the draft, for every editor (the server resets the
   * live session). Resolves true on success.
   */
  restore: (versionId: string) => Promise<boolean>
  /**
   * "Retry now" after a failed save: the server saves the session at once. The `saved` or
   * `saveFailed` event updates the top bar. Resolves true when the draft was saved.
   */
  retrySave: () => Promise<boolean>
  /** Saves a new title (a draft, when the collection has drafts). Resolves true on success. */
  rename: (title: string) => Promise<boolean>
  /** A `saved` or `published` event from the live stream. */
  handleEvent: (event: LiveSavedEvent | LivePublishedEvent) => void
}

const DONE: Record<PublishAction, string> = {
  publish: 'published',
  unpublish: 'unpublished',
  revert: 'reverted to its published version',
  restore: 'restored an older version of',
}

const REFRESH_DELAY_MS = 250

/** The first error message of a Payload REST error response. */
function restError(body: unknown, fallback: string): string {
  const b = body as { errors?: { message?: unknown; data?: { errors?: { message?: unknown }[] } }[]; error?: unknown } | null
  const first = b?.errors?.[0]
  const detail = first?.data?.errors?.map((e) => e.message).filter((m): m is string => typeof m === 'string')
  if (detail && detail.length > 0) return detail.join('\n')
  if (typeof first?.message === 'string') return first.message
  if (typeof b?.error === 'string') return b.error
  return fallback
}

/** The status after a save: a published save is "published", a draft save over a published version is "changed". */
export function statusAfterSave(meta: BuilderDocMeta, savedStatus: string | undefined): DocStatus | null {
  if (!meta.drafts) return null
  if (savedStatus === 'published') return 'published'
  return meta.publishedAt ? 'changed' : 'draft'
}

/**
 * Whether Publish can run now. Shared by the Publish button and its shortcut. `changed` is false
 * when nothing changed since the last publish; unsaved session commits count as changes (the
 * server saves them before it publishes). `pending` local changes wait for the server first.
 */
export function publishState(
  meta: BuilderDocMeta,
  busy: DocumentBusy,
  live: { pending: boolean; unsaved: boolean } | null,
): { changed: boolean; pending: boolean; canPublish: boolean } {
  const changed = meta.status !== 'published' || Boolean(live?.unsaved)
  const pending = Boolean(live?.pending)
  return { changed, pending, canPublish: meta.drafts && meta.canUpdate && changed && !pending && busy === null }
}

type DocumentContext = {
  config: BuilderClientConfig
  api: string
  notify: (text: string) => void
  /**
   * A publish failed. Returns the problems' summary ("2 blocks need attention") when the editor
   * can list them, else null (the error text is shown as it is).
   */
  onPublishFailed?: (failure: PublishFailure) => string | null
  /** A publish worked: old problems are gone. */
  onPublished?: () => void
  /** A save changed these top-level document fields (not the layout): their old problems are gone. */
  onFieldsSaved?: (fields: readonly string[]) => void
}

export function createDocumentController(context: DocumentContext, initial: BuilderDocMeta): DocumentController {
  const { config, api, notify } = context
  const meta = createValueStore(initial)
  const busy = createValueStore<DocumentBusy>(null)
  const settingsRequest = createValueStore(0)
  const settingsOpen = createValueStore(false)
  const settingsFocus = createValueStore<SettingsFocus | null>(null)
  const screenRequest = createValueStore<{ screen: DocumentScreen; at: number } | null>(null)
  const path = `${encodeURIComponent(initial.collection)}/${encodeURIComponent(initial.id)}`
  const endpoint = `${config.liveEndpoint}/${path}`
  let refreshTimer: ReturnType<typeof setTimeout> | undefined

  const refresh = async () => {
    try {
      const response = await fetch(`${endpoint}/meta`, { credentials: 'include', headers: { Accept: 'application/json' } })
      if (response.ok) meta.set((await response.json()) as BuilderDocMeta)
    } catch {
      // Offline: keep what is shown. The next event refreshes again.
    }
  }

  const refreshAccess = async () => {
    try {
      const response = await fetch(`${endpoint}/access`, { credentials: 'include', headers: { Accept: 'application/json' } })
      const body = (await response.json().catch(() => null)) as LiveAccessResponse | null
      if (body?.ok) meta.set({ ...meta.get(), fieldAccess: body.fieldAccess })
    } catch {
      // Offline: keep the last answer. The server still refuses edits the user may not make.
    }
  }

  /** PATCH one top-level field over REST, as a draft when the collection has drafts. */
  const patch = async (data: Record<string, unknown>, what: string, locale?: string | null): Promise<boolean> => {
    const current = meta.get()
    const query = `depth=0${current.drafts ? '&draft=true' : ''}${locale ? `&locale=${encodeURIComponent(locale)}` : ''}`
    const response = await fetch(`${api}/${path}?${query}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data),
    })
    if (response.ok) return true
    const body: unknown = await response.json().catch(() => null)
    // 423: Payload's document lock. Someone has the Edit view or the settings drawer open.
    const message =
      response.status === 423
        ? `Not ${what}. Someone else is editing this document’s settings right now. Try again when they finish.`
        : restError(body, `Could not save the document (${response.status}).`)
    toast.error(message)
    return false
  }

  const refreshSoon = () => {
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => void refresh(), REFRESH_DELAY_MS)
  }

  return {
    meta,
    busy,
    settingsRequest,
    openSettings: (focus) => {
      settingsFocus.set(focus ?? null)
      settingsRequest.set(Date.now())
    },
    settingsFocus,
    settingsOpen,
    async settingsLock(take) {
      try {
        // `keepalive`: the release also reaches the server when the tab closes.
        await fetch(`${endpoint}/settings-lock`, { method: take ? 'POST' : 'DELETE', credentials: 'include', keepalive: !take })
      } catch {
        // Offline: the lock expires by itself (Payload's lock duration).
      }
    },
    screenRequest,
    openScreen: (screen) => screenRequest.set({ screen, at: Date.now() }),
    refresh,
    refreshAccess,

    async saveField(name, value, locale) {
      busy.set('rename')
      try {
        if (!(await patch({ [name]: value }, 'saved', locale))) return false
        context.onFieldsSaved?.([name])
        refreshSoon()
        return true
      } catch {
        toast.error('Could not save the document. Check your connection.')
        return false
      } finally {
        busy.set(null)
      }
    },

    async run(action) {
      busy.set(action)
      try {
        const response = await fetch(`${endpoint}/${action}`, { method: 'POST', credentials: 'include' })
        const body = (await response.json().catch(() => null)) as PublishResponse | null
        if (!body?.ok) {
          const failure: PublishFailure = body && !body.ok ? body : { error: `Could not ${action} the document (${response.status}).` }
          const summary = action === 'publish' ? (context.onPublishFailed?.(failure) ?? null) : null
          toast.error(summary ? `Not published: ${summary}.` : (failure.error ?? `Could not ${action} the document.`))
          return false
        }
        if (action === 'publish') context.onPublished?.()
        meta.set(body.meta)
        toast.success(`The ${action === 'revert' ? 'draft changes were dropped' : `document was ${DONE[action]}`}.`)
        return true
      } catch {
        toast.error(`Could not ${action} the document. Check your connection.`)
        return false
      } finally {
        busy.set(null)
      }
    },

    async restore(versionId) {
      busy.set('restore')
      try {
        const response = await fetch(`${endpoint}/restore`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ versionId }),
        })
        const body = (await response.json().catch(() => null)) as PublishResponse | null
        if (!body?.ok) {
          toast.error(body && !body.ok ? body.error : `Could not restore the version (${response.status}).`)
          return false
        }
        meta.set(body.meta)
        const message = body.meta.drafts ? 'The version was restored as the draft. Publish to put it on the site.' : 'The version was restored.'
        toast.success(message)
        // The live session's reset shows "reset to its published version" first: say what happened.
        notify(body.meta.drafts ? 'Restored an older version as the draft.' : 'Restored an older version.')
        return true
      } catch {
        toast.error('Could not restore the version. Check your connection.')
        return false
      } finally {
        busy.set(null)
      }
    },

    async retrySave() {
      try {
        const response = await fetch(`${endpoint}/flush`, { method: 'POST', credentials: 'include' })
        const body = (await response.json().catch(() => null)) as LiveFlushResponse | null
        if (body?.ok) return true
        toast.error(`Still not saved: ${body && !body.ok ? body.error : `the server answered ${response.status}`}`)
        return false
      } catch {
        toast.error('Still not saved: the server cannot be reached. Check your connection.')
        return false
      }
    },

    async rename(title) {
      const current = meta.get()
      const value = title.trim()
      if (!current.titleField || !value || value === current.title) return false
      busy.set('rename')
      try {
        if (!(await patch({ [current.titleField]: value }, 'renamed'))) return false
        meta.set({ ...meta.get(), title: value })
        refreshSoon()
        return true
      } catch {
        toast.error('Could not rename the document. Check your connection.')
        return false
      } finally {
        busy.set(null)
      }
    },

    handleEvent(event) {
      const current = meta.get()
      if (event.type === 'saved') {
        const status = statusAfterSave(current, event.status)
        meta.set({
          ...current,
          status,
          updatedAt: event.updatedAt ?? current.updatedAt,
          publishedAt: status === 'published' ? (event.updatedAt ?? current.publishedAt) : current.publishedAt,
        })
        if (event.fields?.length) context.onFieldsSaved?.(event.fields)
        // A save from the settings drawer may change the title, the slug (preview URL), …
        if (settingsOpen.get()) refreshSoon()
        return
      }
      // Someone else's action: say so. This editor's own action shows a toast instead.
      if (busy.get() === null) notify(`${event.actor.label} ${DONE[event.action]} the document.`)
      refreshSoon()
    },
  }
}
