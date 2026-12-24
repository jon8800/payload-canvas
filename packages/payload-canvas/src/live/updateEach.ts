// Bulk updates of builder documents, one document at a time.
//
// Payload's own bulk update (`payload.update({ collection, where, data })`) reads every document
// before it writes the first one, so it can write an old copy over a save that happens in between.
// The write gate refuses it for builder collections. This helper finds the documents and updates
// each one by ID: every save waits for its turn and goes through the open editor's session.

import type { CollectionSlug, DataFromCollectionSlug, Payload, PayloadRequest, Where } from 'payload'

export type UpdateEachArgs<TSlug extends CollectionSlug> = {
  collection: TSlug
  where: Where
  /** The change, or a function that makes it from the document. `null` skips the document. */
  data: Record<string, unknown> | ((doc: DataFromCollectionSlug<TSlug>) => Record<string, unknown> | null)
  /** Save as drafts. Default false, as `payload.update`. */
  draft?: boolean
  locale?: string
  /** Default true, as in Payload's Local API. */
  overrideAccess?: boolean
  req?: PayloadRequest
  user?: unknown
  context?: Record<string, unknown>
}

export type UpdateEachResult = { updated: Array<string | number>; skipped: Array<string | number>; errors: Array<{ id: string | number; message: string }> }

/** Updates every document that matches `where`, one after the other. An error stops only its own document. */
export async function updateEach<TSlug extends CollectionSlug>(payload: Payload, args: UpdateEachArgs<TSlug>): Promise<UpdateEachResult> {
  const { collection, where, data, draft, ...rest } = args
  const shared = { ...rest, collection, depth: 0 } as Record<string, unknown>
  const find = payload.find as unknown as (options: Record<string, unknown>) => Promise<{ docs: Record<string, unknown>[] }>
  const update = payload.update as unknown as (options: Record<string, unknown>) => Promise<unknown>
  const { docs } = await find.call(payload, { ...shared, where, draft: draft ?? false, pagination: false })
  const result: UpdateEachResult = { updated: [], skipped: [], errors: [] }
  for (const doc of docs) {
    const id = doc.id as string | number
    try {
      const change = typeof data === 'function' ? data(doc as unknown as DataFromCollectionSlug<TSlug>) : data
      if (change === null) {
        result.skipped.push(id)
        continue
      }
      await update.call(payload, { ...shared, id, data: change, draft: draft ?? false })
      result.updated.push(id)
    } catch (error) {
      result.errors.push({ id, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return result
}
