import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PayloadRequest } from 'payload'

import { fakeAdapter } from './adapters/fake'
import { toChatMessages } from './openai-format'
import { cleanSuggestion, parseSuggestItems, suggestEndpoint, type SuggestResponse } from './suggest'
import type { AiAdapter, AiModelRequest } from './types'

const PIXEL = 'data:image/png;base64,iVBORw0KGgo='

describe('suggest', () => {
  it('checks the items', () => {
    assert.equal(typeof parseSuggestItems([]), 'string')
    assert.equal(typeof parseSuggestItems([{ id: 'a', kind: 'poem' }]), 'string')
    assert.equal(typeof parseSuggestItems([{ id: 'a', kind: 'alt' }]), 'string')
    assert.equal(typeof parseSuggestItems([{ id: 'a', kind: 'alt', image: 'https://example.com/a.png' }]), 'string')
    assert.equal(typeof parseSuggestItems([{ id: 'a', kind: 'toString' }]), 'string')
    assert.deepEqual(parseSuggestItems([{ id: 'a', kind: 'alt', image: PIXEL, context: 3 }]), [{ id: 'a', kind: 'alt', context: '', image: PIXEL }])
  })

  it('cleans the answer', () => {
    assert.equal(cleanSuggestion('"A red bike by a wall."\n', 'alt'), 'A red bike by a wall')
    assert.ok(cleanSuggestion('word '.repeat(80), 'metaDescription').length <= 155)
    assert.equal(cleanSuggestion('What we do. How we work.', 'metaDescription'), 'What we do. How we work.')
  })

  it('answers every item, keeps the failures apart, and refuses other users', async () => {
    const seen: AiModelRequest[] = []
    const adapter = fakeAdapter({
      steps: (request) => {
        seen.push(request)
        if (JSON.stringify(request.messages).includes('broken')) return { type: 'error', code: 'api_error', message: 'Down' }
        return { content: [{ type: 'text', text: 'A cat on a sofa.' }] }
      },
    })
    const call = async (over: { user?: unknown; adapter?: AiAdapter | string; allowed?: boolean } = {}) => {
      const endpoint = suggestEndpoint({ adapterFor: async () => over.adapter ?? adapter, canUpdate: async () => over.allowed ?? true })
      const data = { collection: 'pages', id: 1, language: 'German', items: [{ id: 'a', kind: 'alt', image: PIXEL, context: 'Our cats' }, { id: 'b', kind: 'metaTitle', context: 'broken' }] }
      const response = await (endpoint.handler as (req: PayloadRequest) => Promise<Response>)({ user: 'user' in over ? over.user : { id: 1 }, data } as unknown as PayloadRequest)
      return { status: response.status, body: (await response.json()) as SuggestResponse }
    }
    assert.deepEqual((await call()).body, { ok: true, texts: { a: 'A cat on a sofa' }, failed: { b: 'Down' } })
    assert.match(JSON.stringify(seen[0]?.system), /German/)
    assert.equal((await call({ user: null })).status, 401)
    assert.equal((await call({ allowed: false })).status, 403)
    assert.deepEqual(await call({ adapter: 'No key' }), { status: 503, body: { ok: false, error: 'No key' } })
  })

  it('sends a picture in the OpenAI format', () => {
    const [, message] = toChatMessages('s', [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA' } }, { type: 'text', text: 'What is it?' }] }])
    assert.deepEqual(message, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }, { type: 'text', text: 'What is it?' }] })
  })
})
