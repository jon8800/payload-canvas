// The list's Publish and Unpublish against a real Payload, over its REST API as the signed-in
// user: each document is saved by ID through the write gate, Publish makes the newest draft the
// published version, Unpublish sets the document back to draft, one failure does not stop the
// others, and "select all" finds the documents with the list's filter and the user's read access.

import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { APIError, buildConfig, getPayload, handleEndpoints, type CollectionConfig, type Payload, type Where } from 'payload'

import { changeStatus, statusWhere, type StatusAction, type StatusRequest } from '../admin/list/bulkStatus'
import { defaultWriteGate, writeKey } from '../live/writeGate'
import { memoryAdapter } from './memoryAdapter.test-data'
import { BULK_STATUS_COMPONENT, websiteBuilder } from './index'

type Role = 'admin' | 'editor' | 'viewer'
const roleOf = (req: { user?: unknown }) => (req.user as { role?: Role } | null | undefined)?.role

/** Every update Payload ran on `pages`: its id and its `where`. */
const updates: { id: unknown; where: unknown }[] = []

const users: CollectionConfig = {
  slug: 'users',
  auth: true,
  fields: [{ name: 'role', type: 'select', options: ['admin', 'editor', 'viewer'] }],
}
const pages: CollectionConfig = {
  slug: 'pages',
  versions: { drafts: true },
  admin: { useAsTitle: 'title', components: { beforeListTable: ['@/components/ListNote#ListNote'] } },
  access: {
    // An editor never sees the secret pages.
    read: ({ req }) => (roleOf(req) === 'editor' ? { secret: { not_equals: true } } : Boolean(req.user)),
    create: () => true,
    update: ({ req }) => roleOf(req) !== 'viewer',
    delete: () => true,
  },
  hooks: {
    beforeOperation: [
      ({ args, operation }) => {
        if (operation === 'update') updates.push({ id: (args as { id?: unknown }).id, where: (args as { where?: unknown }).where })
        return args
      },
    ],
    beforeChange: [
      ({ data }) => {
        if ((data as { title?: unknown }).title === 'Refused' && (data as { _status?: unknown })._status === 'published') {
          throw new APIError('Refused by a hook.', 400, undefined, true)
        }
        return data
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'category', type: 'text' },
    { name: 'secret', type: 'checkbox' },
  ],
}
/** Drafts, but not a builder collection. */
const notes: CollectionConfig = { slug: 'notes', versions: { drafts: true }, fields: [{ name: 'title', type: 'text' }] }
/** A builder collection without drafts. */
const cards: CollectionConfig = { slug: 'cards', fields: [{ name: 'title', type: 'text' }] }

const memory = memoryAdapter()
let payload: Payload
const tokens = {} as Record<Role, string>

function rest(method: string, path: string, token: string, body?: string): Promise<Response> {
  return handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api${path}`, {
      method,
      headers: { Authorization: `JWT ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body,
    }),
  })
}

/** The list's requests, as `role`. */
const requestAs =
  (role: Role): StatusRequest =>
  (path, init) =>
    rest(init?.method ?? 'GET', `/pages${path}`, tokens[role], init?.body)

const byId = <T extends { id: unknown }>(rows: T[]) => rows.toSorted((a, b) => Number(a.id) - Number(b.id))

/** Runs an action as the list does. The answer is in id order (Payload finds the documents in the collection's sort). */
async function run(action: StatusAction, role: Role, selection: { ids?: (number | string)[]; selectAll?: boolean; listWhere?: Where }) {
  const result = await changeStatus({
    action,
    where: statusWhere({ action, ids: selection.ids ?? [], selectAll: selection.selectAll ?? false, listWhere: selection.listWhere }),
    request: requestAs(role),
    titleField: 'title',
    unknownError: 'Unknown',
  })
  return { changed: result.changed.toSorted((a, b) => Number(a) - Number(b)), failed: byId(result.failed), ...(result.error ? { error: result.error } : {}) }
}

/** The updates Payload ran since `updates` was emptied, in id order. */
const ran = () => byId(updates)

type Seed = { title?: string; category?: string; secret?: boolean }

/** A page that was never published. */
const draft = async (data: Seed) => (await payload.create({ collection: 'pages', draft: true, overrideAccess: true, data: data as never })).id as number

/** A published page. With `next`: a newer draft on top of it. */
async function published(data: Seed, next?: Seed): Promise<number> {
  const doc = await payload.create({ collection: 'pages', overrideAccess: true, data: { ...data, _status: 'published' } as never })
  if (next) await payload.update({ collection: 'pages', id: doc.id, draft: true, overrideAccess: true, data: next as never })
  return doc.id as number
}

const stored = (id: number) => memory.stored('pages', id) as { title?: string; _status?: string } | null
/** The newest version of a page, as the edit view opens it. */
const newest = async (id: number) => (await payload.findByID({ collection: 'pages', id, draft: true, overrideAccess: true })) as { title?: string; _status?: string }

before(async () => {
  const config = await buildConfig({
    secret: 'bulk-status-payload-test-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    admin: { user: 'users' },
    db: memory.adapter,
    collections: [users, pages, notes, cards],
    plugins: [
      websiteBuilder({
        collections: { pages: {}, cards: {} },
        blocks: [{ type: 'heading', label: 'Heading', fields: [{ name: 'text', type: 'text' }] }],
        css: { entry: 'globals.css' },
        theme: false,
        savedSections: false,
      }),
    ],
  })
  payload = await getPayload({ config })
  for (const role of ['admin', 'editor', 'viewer'] as const) {
    const email = `${role}@example.test`
    await payload.create({ collection: 'users', data: { email, password: 'pass-1234', role } as never, overrideAccess: true })
    tokens[role] = (await payload.login({ collection: 'users', data: { email, password: 'pass-1234' } })).token as string
  }
})

const beforeListTable = (slug: string) => payload.collections[slug].config.admin.components?.beforeListTable ?? []

describe('the list of a builder collection', () => {
  it('gets the Publish and Unpublish component, after the collection\'s own components', () => {
    assert.deepEqual(beforeListTable('pages'), ['@/components/ListNote#ListNote', BULK_STATUS_COMPONENT])
    assert.equal(payload.collections.pages.config.disableBulkEdit, true, 'Edit stays off')
  })

  it('other collections do not get it', () => {
    assert.deepEqual(beforeListTable('notes'), [])
    assert.notEqual(payload.collections.notes.config.disableBulkEdit, true)
  })

  it('refuses Payload\'s own bulk Publish (one update with `where`)', async () => {
    const id = await draft({ title: 'Bulk' })
    const response = await rest('PATCH', `/pages?draft=true&where[id][in][0]=${id}`, tokens.admin, JSON.stringify({ _status: 'published' }))
    // Over REST, Payload refuses it itself: the collection has bulk edit off.
    assert.equal(response.status, 403)
    // The Local API reaches the write gate, which refuses it with a 409.
    await assert.rejects(
      payload.update({ collection: 'pages', where: { id: { equals: id } }, draft: true, overrideAccess: true, data: { _status: 'published' } as never }),
      (error: { status?: number; message?: string }) => error.status === 409 && /bulk updates of "pages" are not supported/.test(error.message ?? ''),
    )
    assert.equal(stored(id)?._status, 'draft')
  })
})

describe('Publish for the selected rows', () => {
  it('makes the newest draft the published version, one update by ID per document', async () => {
    const fresh = await draft({ title: 'Fresh' })
    const changed = await published({ title: 'Old text' }, { title: 'New text' })
    const live = await published({ title: 'Live' })
    assert.equal(stored(changed)?.title, 'Old text', 'the site still shows the published version')

    updates.length = 0
    const result = await run('publish', 'admin', { ids: [fresh, changed, live] })

    // A page that is published already, without a newer draft, is left alone (as in Payload).
    assert.deepEqual(result, { changed: [fresh, changed], failed: [] })
    assert.deepEqual([stored(fresh)?.title, stored(fresh)?._status], ['Fresh', 'published'])
    assert.deepEqual([stored(changed)?.title, stored(changed)?._status], ['New text', 'published'])
    assert.deepEqual([(await newest(changed)).title, (await newest(changed))._status], ['New text', 'published'])
    assert.deepEqual(ran(), [
      { id: fresh, where: undefined },
      { id: changed, where: undefined },
    ])
  })

  it('waits for the write gate of each document', async () => {
    const first = await draft({ title: 'Held' })
    const second = await draft({ title: 'Free' })
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    // Another save of the first page is running.
    const other = defaultWriteGate().run(writeKey('pages', first), {}, () => held)
    let done = false
    const running = run('publish', 'admin', { ids: [first, second] }).then((result) => {
      done = true
      return result
    })
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(done, false, 'the save of the first page waits')
    assert.equal(stored(first)?._status, 'draft', 'it is not written while it waits')
    release()
    await other
    assert.deepEqual(await running, { changed: [first, second], failed: [] })
    assert.deepEqual([stored(first)?._status, stored(second)?._status], ['published', 'published'])
  })

  it('a document that fails does not stop the others', async () => {
    const good = await draft({ title: 'Good' })
    const invalid = await draft({ category: 'no title' })
    const refused = await draft({ title: 'Refused' })
    const last = await draft({ title: 'Last' })

    const result = await run('publish', 'admin', { ids: [good, invalid, refused, last] })

    assert.deepEqual(result.changed, [good, last])
    assert.deepEqual(result.failed, [
      { id: invalid, title: String(invalid), message: 'The following field is invalid: Title' },
      { id: refused, title: 'Refused', message: 'Refused by a hook.' },
    ])
    assert.deepEqual([good, invalid, refused, last].map((id) => stored(id)?._status), ['published', 'draft', 'draft', 'published'])
  })

  it('a user who may not update changes nothing', async () => {
    const id = await draft({ title: 'Not yours' })
    const result = await run('publish', 'viewer', { ids: [id] })
    assert.deepEqual(result.changed, [])
    assert.deepEqual(result.failed, [{ id, title: 'Not yours', message: 'You are not allowed to perform this action.' }])
    assert.equal(stored(id)?._status, 'draft')
  })
})

describe('"Select all" across pages', () => {
  it('publishes the documents of the list\'s filter that the user may read, and no others', async () => {
    const inFilter = [await draft({ title: 'Tea 1', category: 'tea' }), await draft({ title: 'Tea 2', category: 'tea' }), await published({ title: 'Tea 3', category: 'tea' }, { title: 'Tea 3 new' })]
    const secret = await draft({ title: 'Tea secret', category: 'tea', secret: true })
    const outside = await draft({ title: 'Coffee', category: 'coffee' })

    updates.length = 0
    // No ticked ids: the selection is the filter itself.
    const result = await run('publish', 'editor', { selectAll: true, listWhere: { category: { equals: 'tea' } } })

    assert.deepEqual(result, { changed: inFilter, failed: [] })
    assert.deepEqual(inFilter.map((id) => stored(id)?._status), ['published', 'published', 'published'])
    assert.equal(stored(inFilter[2])?.title, 'Tea 3 new')
    assert.equal(stored(secret)?._status, 'draft', 'a page the editor cannot read')
    assert.equal(stored(outside)?._status, 'draft', 'a page outside the filter')
    assert.deepEqual(ran(), inFilter.map((id) => ({ id, where: undefined })))
  })
})

describe('Unpublish for the selected rows', () => {
  it('takes a page offline whose newest draft is not valid', async () => {
    const id = await published({ title: 'Live' }, { title: '' })
    assert.deepEqual(await run('unpublish', 'admin', { ids: [id] }), { changed: [id], failed: [] })
    assert.equal(stored(id)?._status, 'draft')
  })

  it('sets each published document back to draft and keeps its newest draft', async () => {
    const live = await published({ title: 'Live' })
    const changed = await published({ title: 'Old text' }, { title: 'New text' })
    const never = await draft({ title: 'Never published' })

    updates.length = 0
    const result = await run('unpublish', 'admin', { ids: [live, changed, never] })

    // A page that was never published is left alone (as in Payload).
    assert.deepEqual(result, { changed: [live, changed], failed: [] })
    assert.deepEqual([stored(live)?._status, stored(changed)?._status], ['draft', 'draft'])
    assert.deepEqual([(await newest(live))._status, (await newest(changed))._status], ['draft', 'draft'])
    assert.equal((await newest(changed)).title, 'New text', 'the edit view still opens the newest draft')
    assert.deepEqual(ran(), [
      { id: live, where: undefined },
      { id: changed, where: undefined },
    ])
    // The list shows "Changed" for a draft with a published version. A page that was published
    // once has none left, so it shows "Draft".
    const leftPublished = await payload.findVersions({ collection: 'pages', overrideAccess: true, where: { and: [{ parent: { equals: live } }, { 'version._status': { equals: 'published' } }] } })
    assert.equal(leftPublished.totalDocs, 0)
    // The public site reads published documents only: none of the two is left.
    const site = await payload.find({ collection: 'pages', overrideAccess: true, where: { and: [{ id: { in: [live, changed] } }, { _status: { equals: 'published' } }] } })
    assert.equal(site.totalDocs, 0)
  })
})
