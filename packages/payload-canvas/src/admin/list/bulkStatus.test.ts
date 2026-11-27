// The list's Publish and Unpublish, without a server: when they are offered, which documents they
// pick, and the requests they send. bulkStatus.payload.test.ts runs them against a real Payload.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Where } from 'payload'

import { changeStatus, offersStatusActions, statusWhere, type StatusRequest } from './bulkStatus'

type Call = { path: string; method: string; body?: string }

/** A fake REST API: `docs` answers the find, `answers` the save of each id (default 200). */
function fakeApi(docs: Record<string, unknown>[], answers: Record<string, () => Response | Promise<Response>> = {}) {
  const calls: Call[] = []
  const request: StatusRequest = async (path, init) => {
    calls.push({ path, method: init?.method ?? 'GET', ...(init ? { body: init.body } : {}) })
    if (!init) return Response.json({ docs })
    const id = decodeURIComponent(path.slice(1).split('?')[0])
    return (await answers[id]?.()) ?? Response.json({ doc: { id } })
  }
  return { calls, request }
}

describe('offersStatusActions', () => {
  it('needs drafts and update permission', () => {
    assert.equal(offersStatusActions({ drafts: true, canUpdate: true }), true)
    assert.equal(offersStatusActions({ drafts: { autosave: true }, canUpdate: true }), true)
    assert.equal(offersStatusActions({ drafts: false, canUpdate: true }), false)
    assert.equal(offersStatusActions({ drafts: undefined, canUpdate: true }), false)
    assert.equal(offersStatusActions({ drafts: true, canUpdate: false }), false)
    assert.equal(offersStatusActions({ drafts: true, canUpdate: undefined }), false)
  })
})

describe('statusWhere', () => {
  it('picks the ticked rows that are not in the target status yet', () => {
    assert.deepEqual(statusWhere({ action: 'publish', ids: [3, 5], selectAll: false, listWhere: { category: { equals: 'a' } } }), {
      and: [{ _status: { not_equals: 'published' } }, { id: { in: [3, 5] } }],
    })
    assert.deepEqual(statusWhere({ action: 'unpublish', ids: ['x'], selectAll: false }), {
      and: [{ _status: { not_equals: 'draft' } }, { id: { in: ['x'] } }],
    })
  })

  it('with "select all" across pages: the list\'s filter and search, not the ticked rows', () => {
    assert.deepEqual(
      statusWhere({
        action: 'publish',
        ids: [3, 5],
        selectAll: true,
        listWhere: { and: [{ category: { equals: 'a' } }] },
        searchWhere: { or: [{ title: { like: 'tea' } }] },
      }),
      { and: [{ _status: { not_equals: 'published' } }, { or: [{ title: { like: 'tea' } }] }, { category: { equals: 'a' } }] },
    )
    // No filter: every document that is not in the target status.
    assert.deepEqual(statusWhere({ action: 'unpublish', ids: [], selectAll: true }), { and: [{ _status: { not_equals: 'draft' } }] })
  })
})

const where: Where = { and: [{ _status: { not_equals: 'published' } }, { id: { in: [1, 2] } }] }
const refused: StatusRequest = async () => Response.json({ errors: [{ message: 'You are not allowed to perform this action.' }] }, { status: 403 })
const offline: StatusRequest = async () => {
  throw new TypeError('Failed to fetch')
}

describe('changeStatus', () => {
  it('finds the documents once, then saves each one by ID, one after the other', async () => {
    let running = 0
    let most = 0
    const slow = async () => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return Response.json({})
    }
    const api = fakeApi([{ id: 1, title: 'One' }, { id: 2, title: 'Two' }, { id: 'a b', title: 'Three' }], { '1': slow, '2': slow, 'a b': slow })
    const result = await changeStatus({ action: 'publish', where, request: api.request, locale: 'en', titleField: 'title', unknownError: 'Unknown' })

    assert.deepEqual(result, { changed: [1, 2, 'a b'], failed: [] })
    assert.equal(most, 1, 'one save at a time')
    const [find, ...saves] = api.calls
    assert.equal(find.method, 'GET')
    const params = new URLSearchParams(find.path.slice(1))
    assert.equal(params.get('draft'), 'true', 'the query looks at the newest version')
    assert.equal(params.get('limit'), '0', 'every match, not one page')
    assert.equal(params.get('depth'), '0')
    assert.equal(params.get('locale'), 'en')
    assert.equal(params.get('select[title]'), 'true')
    assert.equal(params.get('where[and][0][_status][not_equals]'), 'published')
    assert.deepEqual([params.get('where[and][1][id][in][0]'), params.get('where[and][1][id][in][1]')], ['1', '2'])
    assert.deepEqual(saves, [
      { path: '/1?depth=0&draft=true&locale=en', method: 'PATCH', body: '{"_status":"published"}' },
      { path: '/2?depth=0&draft=true&locale=en', method: 'PATCH', body: '{"_status":"published"}' },
      { path: '/a%20b?depth=0&draft=true&locale=en', method: 'PATCH', body: '{"_status":"published"}' },
    ])
    assert.ok(saves.every((call) => !call.path.includes('where')), 'no bulk update')
  })

  it('unpublish saves `_status: draft` by ID, as the Unpublish button of the edit view does', async () => {
    const api = fakeApi([{ id: 7 }])
    const result = await changeStatus({ action: 'unpublish', where: { id: { in: [7] } }, request: api.request, locale: 'en', unknownError: 'Unknown' })
    assert.deepEqual(result, { changed: [7], failed: [] })
    assert.ok(!api.calls[0].path.includes('draft=true'), 'the query looks at the published documents')
    assert.deepEqual(api.calls[1], { path: '/7?depth=0&unpublishAllLocales=true', method: 'PATCH', body: '{"_status":"draft"}' })
  })

  it('a document that fails does not stop the others, and keeps the server\'s reason', async () => {
    const api = fakeApi([{ id: 1, title: 'One' }, { id: 2, title: 'Two' }, { id: 3, title: '' }, { id: 4, title: 'Four' }, { id: 5, title: 'Five' }], {
      '1': () => Response.json({ errors: [{ message: 'Not saved: another save of this document is still running (waited 30 s). Try again in a moment.' }] }, { status: 409 }),
      '3': () => Response.json({ errors: [{ message: 'The following field is invalid: Title' }] }, { status: 400 }),
      '4': () => new Response('Bad gateway', { status: 502 }),
      '5': () => Promise.reject(new TypeError('Failed to fetch')),
    })
    const result = await changeStatus({ action: 'publish', where, request: api.request, titleField: 'title', unknownError: 'Unknown' })
    assert.deepEqual(result.changed, [2])
    assert.deepEqual(result.failed, [
      { id: 1, title: 'One', message: 'Not saved: another save of this document is still running (waited 30 s). Try again in a moment.' },
      { id: 3, title: '3', message: 'The following field is invalid: Title' },
      { id: 4, title: 'Four', message: 'Unknown' },
      { id: 5, title: 'Five', message: 'Unknown' },
    ])
    assert.equal(api.calls.length, 6, 'every document was tried')
  })

  it('saves nothing when the documents cannot be found', async () => {
    assert.deepEqual(await changeStatus({ action: 'publish', where, request: refused, unknownError: 'Unknown' }), {
      changed: [],
      failed: [],
      error: 'You are not allowed to perform this action.',
    })
    assert.deepEqual(await changeStatus({ action: 'publish', where, request: offline, unknownError: 'Unknown' }), { changed: [], failed: [], error: 'Unknown' })
  })
})
