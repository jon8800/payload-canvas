import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CollectionConfig, Config, PayloadRequest } from 'payload'

import { CLEAR_PAGES_PATH, shownCollections, staticPagesHooks, visibleChange, withStaticPages } from './staticPages'

const collection = (slug: string, relationTo: string[] = [], extra: Partial<CollectionConfig> = {}): CollectionConfig => ({
  slug,
  fields: [{ type: 'tabs', tabs: [{ label: 'A', fields: relationTo.map((to) => ({ name: to, type: 'relationship' as const, relationTo: to })) }] }],
  ...extra,
})
const collections = [
  collection('pages', ['users'], { versions: { drafts: true } }),
  collection('posts', ['categories']),
  collection('users', ['companies']),
  collection('categories'),
  collection('companies'),
  collection('media', [], { upload: true }),
  collection('form-submissions', ['pages']),
]

describe('shownCollections', () => {
  it('takes the builder collections, uploads and what they point to, not what points at them', () => {
    assert.deepEqual([...shownCollections(collections, ['pages', 'posts'])].toSorted(), ['categories', 'media', 'pages', 'posts', 'users'])
  })
})

describe('visibleChange', () => {
  it('ignores a sign-in', () => {
    assert.equal(visibleChange({ name: 'A', sessions: [1], updatedAt: 2 }, { name: 'A', sessions: [], updatedAt: 1 }), false)
    assert.equal(visibleChange({ name: 'B' }, { name: 'A' }), true)
    assert.equal(visibleChange({ name: 'A' }, undefined), true)
  })
})

describe('staticPagesHooks', () => {
  const drafts = { slug: 'pages', versions: { drafts: {} } }
  /** How often one save clears. `stored`: the status of the public document after it. */
  const clears = async (doc: Record<string, unknown>, previousDoc: Record<string, unknown> | undefined, stored = 'draft', context = {}) => {
    let count = 0
    const { afterChange } = staticPagesHooks(() => count++)
    const req = { context, payload: { findByID: async () => ({ _status: stored }) } } as unknown as PayloadRequest
    await afterChange({ collection: drafts, doc: { id: 1, ...doc }, previousDoc, req } as never)
    return count
  }
  /** How often a save clears that looks like one draft after another, while a public version exists. */
  const clearsUnseen = async (draft: boolean) => {
    let count = 0
    const { beforeOperation, afterChange } = staticPagesHooks(() => count++)
    const req = { context: {}, payload: { findByID: async () => ({ _status: 'published' }) } } as unknown as PayloadRequest
    await beforeOperation({ args: { draft }, collection: drafts, operation: 'update', req } as never)
    await afterChange({ collection: drafts, doc: { id: 1, _status: 'draft' }, previousDoc: { _status: 'draft' }, operation: 'update', req } as never)
    return count
  }
  it('clears on a publish and an unpublish', async () => {
    assert.equal(await clears({ _status: 'published' }, { _status: 'draft' }), 1)
    assert.equal(await clears({ _status: 'draft' }, { _status: 'published' }, 'draft'), 1)
  })
  it('does not clear for drafts, also not for the first one after a publish', async () => {
    assert.equal(await clears({ _status: 'draft' }, { _status: 'draft' }), 0)
    assert.equal(await clears({ _status: 'draft' }, { _status: 'published' }, 'published'), 0)
  })
  it('clears for an unpublish with a newer draft, which looks like one draft after another', async () => {
    assert.deepEqual([await clearsUnseen(false), await clearsUnseen(true)], [1, 0])
  })
  it('clears for an unpublished global, not for its drafts', () => {
    const global = { slug: 'site', versions: { drafts: {} } }
    for (const draft of [false, true]) {
      let count = 0
      const { beforeGlobalOperation, afterGlobalChange } = staticPagesHooks(() => count++)
      const req = {} as PayloadRequest
      void beforeGlobalOperation({ args: { draft }, global, operation: 'update', req } as never)
      void afterGlobalChange({ global, doc: { _status: 'draft' }, req } as never)
      assert.equal(count, draft ? 0 : 1)
    }
  })
  it('follows context.disableRevalidate', async () => {
    assert.equal(await clears({ _status: 'published' }, undefined, 'published', { disableRevalidate: true }), 0)
  })
  it('clears when a published document is deleted, not a draft', () => {
    let count = 0
    const { afterDelete } = staticPagesHooks(() => count++)
    for (const _status of ['draft', 'published']) void afterDelete({ collection: drafts, doc: { _status }, req: {} } as never)
    assert.equal(count, 1)
  })
})

const hooked = (list: { slug: string; hooks?: { afterChange?: unknown[] } }[]) => list.filter((item) => item.hooks?.afterChange?.length).map((item) => item.slug)

describe('withStaticPages', () => {
  const config = { collections, globals: [{ slug: 'site', fields: [] }, { slug: 'theme', fields: [] }, { slug: 'admin-notes', fields: [] }] } as unknown as Config
  it('adds hooks where content shows, and keeps the others', () => {
    const out = withStaticPages(config, { ignoreGlobals: ['admin-notes'] }, ['pages'], ['theme'])
    assert.deepEqual(hooked(out.collections as never), ['pages', 'users', 'media'])
    assert.deepEqual(hooked(out.globals as never), ['site'])
  })
  it('refuses a collection that does not exist', () => {
    assert.throws(() => withStaticPages(config, { collections: ['nope'] }, [], []), /"nope", which is not a collection/)
  })
  it('clears over HTTP only with the token', async () => {
    const endpoint = (withStaticPages(config, {}, [], []).endpoints as { path: string; handler: (req: PayloadRequest) => Response }[]).find((item) => item.path === CLEAR_PAGES_PATH)!
    for (const token of [null, '', 'x'.repeat(64), 'é'.repeat(64)]) {
      const headers = new Headers(token === null ? {} : { 'x-builder-token': token })
      assert.equal((await endpoint.handler({ headers, payload: { secret: 's' } } as unknown as PayloadRequest)).status, 401)
    }
  })
})
