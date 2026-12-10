import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Payload, PayloadRequest } from 'payload'
import { PAGE_CSS_KEEP_MS, PAGE_CSS_KEY_PREFIX, pageCssEndpoint, pageCssHash, prunePageCss, storePageCss } from './pageSheet'
import { pageCssLink } from '../react/server'

/** A Payload with an in-memory key-value store that counts its writes. */
function fakePayload(api = '/api') {
  const data = new Map<string, unknown>()
  let writes = 0
  const warnings: unknown[] = []
  const kv = {
    get: async (key: string) => (data.has(key) ? structuredClone(data.get(key)) : null),
    set: async (key: string, value: unknown) => {
      writes++
      data.set(key, structuredClone(value))
    },
    has: async (key: string) => data.has(key),
    delete: async (key: string) => void data.delete(key),
    keys: async () => [...data.keys()],
    clear: async () => data.clear(),
  }
  const payload = { kv, config: { routes: { api } }, logger: { warn: (value: unknown) => warnings.push(value), error: () => undefined } } as unknown as Payload
  return { payload, data, warnings, writes: () => writes }
}

async function get(payload: Payload, file: string) {
  const endpoint = pageCssEndpoint()
  return endpoint.handler({ payload, routeParams: { file } } as unknown as PayloadRequest)
}

describe('page stylesheets', () => {
  it('gives the same CSS the same hash and other CSS another hash', () => {
    assert.equal(pageCssHash('.a{color:red}'), pageCssHash('.a{color:red}'))
    assert.notEqual(pageCssHash('.a{color:red}'), pageCssHash('.a{color:blue}'))
    assert.match(pageCssHash('.a{}'), /^[a-f0-9]{20}$/)
  })

  it('returns a link to the stored CSS, and the endpoint serves it for a year', async () => {
    const { payload } = fakePayload()
    const props = await pageCssLink(payload, '.a{color:red}')
    assert.deepEqual(props, { cssHref: `/api/builder/page-css/${pageCssHash('.a{color:red}')}.css` })
    const response = await get(payload, `${pageCssHash('.a{color:red}')}.css`)
    assert.equal(response.status, 200)
    assert.equal(await response.text(), '.a{color:red}')
    assert.equal(response.headers.get('Content-Type'), 'text/css; charset=utf-8')
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=31536000, immutable')
  })

  it('uses the API route and an origin', async () => {
    const { payload } = fakePayload('/cms-api')
    const props = await pageCssLink(payload, '.b{}', { origin: 'https://cms.example.com' })
    assert.equal(props.cssHref, `https://cms.example.com/cms-api/builder/page-css/${pageCssHash('.b{}')}.css`)
  })

  it('returns nothing without CSS', async () => {
    const { payload, writes } = fakePayload()
    assert.deepEqual(await pageCssLink(payload, ''), {})
    assert.deepEqual(await pageCssLink(payload, null), {})
    assert.equal(writes(), 0)
  })

  it('keeps the CSS in the page when the store fails', async () => {
    const { payload, warnings } = fakePayload()
    ;(payload.kv as { set: unknown }).set = async () => {
      throw new Error('relation "payload_kv" does not exist')
    }
    assert.deepEqual(await pageCssLink(payload, '.c{}'), { css: '.c{}' })
    assert.equal(warnings.length, 1)
  })

  it('writes the same CSS once a day per process, also when pages render at the same time', async () => {
    const { payload, writes } = fakePayload()
    const now = Date.now()
    await Promise.all([storePageCss(payload, '.d{}', now), storePageCss(payload, '.d{}', now), storePageCss(payload, '.d{}', now)])
    await storePageCss(payload, '.d{}', now + 60_000)
    assert.equal(writes(), 1)
    await storePageCss(payload, '.d{}', now + 25 * 60 * 60 * 1000)
    assert.equal(writes(), 2)
  })

  it('answers 404 for an unknown or malformed file', async () => {
    const { payload } = fakePayload()
    assert.equal((await get(payload, `${'a'.repeat(20)}.css`)).status, 404)
    assert.equal((await get(payload, '../secret.css')).status, 404)
    assert.equal((await get(payload, 'abc.css')).status, 404)
  })

  it('deletes sheets unused for 30 days, but not the ones this process wrote or a browser asked for', async () => {
    const { payload, data } = fakePayload()
    const now = Date.now()
    const old = now - PAGE_CSS_KEEP_MS - 1000
    data.set(`${PAGE_CSS_KEY_PREFIX}${pageCssHash('.old{}')}`, { css: '.old{}', at: old })
    data.set(`${PAGE_CSS_KEY_PREFIX}${pageCssHash('.asked{}')}`, { css: '.asked{}', at: old })
    data.set(`${PAGE_CSS_KEY_PREFIX}${pageCssHash('.recent{}')}`, { css: '.recent{}', at: now - 1000 })
    data.set('other-plugin:key', { at: old })
    // A browser asks for a sheet: its time is written again.
    assert.equal((await get(payload, `${pageCssHash('.asked{}')}.css`)).status, 200)
    await storePageCss(payload, '.mine{}', old)
    assert.equal(await prunePageCss(payload, now), 1)
    assert.deepEqual(
      [...data.keys()].toSorted(),
      [
        'other-plugin:key',
        `${PAGE_CSS_KEY_PREFIX}${pageCssHash('.asked{}')}`,
        `${PAGE_CSS_KEY_PREFIX}${pageCssHash('.mine{}')}`,
        `${PAGE_CSS_KEY_PREFIX}${pageCssHash('.recent{}')}`,
      ].toSorted(),
    )
    // At most once a day.
    assert.equal(await prunePageCss(payload, now + 1000), 0)
  })
})
