// Publish and Unpublish for the rows selected in a builder collection's list.
//
// Payload's own bulk Publish sends one update with `where`. The write gate refuses that
// (live/writeGate.ts): Payload reads every document before it writes any, so it could write over a
// save that commits in between. Here the documents are found first, with the same query as
// Payload's PublishMany / UnpublishMany and the user's own read access. Then each one is saved by
// ID, one after the other, with the request Payload sends for a single document. Every save takes
// the document's gate, and one that fails does not stop the rest.
//
// No React here: the list component (BulkStatusActions.tsx) and the tests share this file.

import type { Where } from 'payload'
import { combineWhereConstraints } from 'payload/shared'

import { whereParams } from '../../react/canvas/fetchDocs'

export type StatusAction = 'publish' | 'unpublish'

/** The `_status` each action saves. */
export const STATUS = { publish: 'published', unpublish: 'draft' } as const

type Id = string | number

export type StatusFailure = { id: Id; title: string; message: string }

export type StatusResult = {
  /** The documents that were saved. */
  changed: Id[]
  /** The documents that were not, each with the server's reason. */
  failed: StatusFailure[]
  /** Set when the documents could not be found at all: nothing was saved. */
  error?: string
}

/** Sends one request to the collection's REST path. `path` starts with `?` or `/`. */
export type StatusRequest = (path: string, init?: { method: 'PATCH'; body: string }) => Promise<Response>

/** True when the list offers Publish and Unpublish: the collection has drafts and the user may update. */
export const offersStatusActions = (args: { drafts: unknown; canUpdate: unknown }) => Boolean(args.drafts) && Boolean(args.canUpdate)

/**
 * The documents an action changes, as Payload's PublishMany / UnpublishMany pick them: not in the
 * target status yet, within the list's search, and either the ticked rows or (with "select all"
 * across pages) the list's current filter.
 */
export function statusWhere(args: { action: StatusAction; ids: Id[]; selectAll: boolean; listWhere?: Where | null; searchWhere?: Where | null }): Where {
  return combineWhereConstraints([
    { _status: { not_equals: STATUS[args.action] } },
    args.searchWhere ?? {},
    args.selectAll ? (args.listWhere ?? {}) : { id: { in: args.ids } },
  ])
}

/** The reason in Payload's error answer, or null. */
async function reason(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { errors?: { message?: unknown }[]; message?: unknown } | null
  const message = body?.errors?.[0]?.message ?? body?.message
  return typeof message === 'string' && message ? message : null
}

/**
 * Finds the documents of `where` and saves each one by ID with the new status.
 *
 * Publish reads and saves with `draft=true`, as Payload's PublishMany does: the query looks at the
 * newest version, and the update by ID starts from the newest version too, so the newest draft
 * becomes the published version.
 *
 * Unpublish sends what the edit view's Unpublish button sends (`_status: 'draft'` with
 * `unpublishAllLocales`). Payload then checks only the status field, so a draft with an empty
 * required field can still be taken offline, and it sets the newest version to draft instead of
 * adding one. A page that was published once then shows "Draft" in the list, not "Changed".
 */
export async function changeStatus(args: {
  action: StatusAction
  where: Where
  request: StatusRequest
  locale?: string | null
  /** The collection's `useAsTitle` field: names a document in the list of failures. */
  titleField?: string
  /** The message for a failure without a reason from the server. */
  unknownError: string
}): Promise<StatusResult> {
  const { action, request, titleField, unknownError } = args
  const publish = action === 'publish'
  const find = new URLSearchParams({ depth: '0', limit: '0' })
  const save = new URLSearchParams({ depth: '0' })
  if (publish) {
    find.set('draft', 'true')
    save.set('draft', 'true')
  } else {
    save.set('unpublishAllLocales', 'true')
  }
  if (args.locale) {
    find.set('locale', args.locale)
    if (publish) save.set('locale', args.locale)
  }
  find.set('select[id]', 'true')
  if (titleField && titleField !== 'id') find.set(`select[${titleField}]`, 'true')
  for (const [name, value] of whereParams(args.where)) find.append(name, value)

  let docs: Record<string, unknown>[]
  try {
    const found = await request(`?${find}`)
    if (!found.ok) return { changed: [], failed: [], error: (await reason(found)) ?? unknownError }
    docs = ((await found.json()) as { docs?: Record<string, unknown>[] }).docs ?? []
  } catch {
    return { changed: [], failed: [], error: unknownError }
  }

  const result: StatusResult = { changed: [], failed: [] }
  const body = JSON.stringify({ _status: STATUS[action] })
  for (const doc of docs) {
    const id = doc.id as Id
    const title = titleField && typeof doc[titleField] === 'string' && doc[titleField] ? (doc[titleField] as string) : String(id)
    try {
      // One document, by ID: Payload's update by ID, through the write gate.
      const saved = await request(`/${encodeURIComponent(String(id))}?${save}`, { method: 'PATCH', body })
      if (saved.ok) result.changed.push(id)
      else result.failed.push({ id, title, message: (await reason(saved)) ?? unknownError })
    } catch {
      result.failed.push({ id, title, message: unknownError })
    }
  }
  return result
}
