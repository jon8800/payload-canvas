import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createSectionsController } from './controller'

const doc = (id: number, name: string) => ({ id, name, blocks: [{ id: `b${id}`, type: 'stack' }] })

describe('saved sections: find by id', () => {
  it('finds a section outside the loaded list by its id, once, and adds it to the list', async () => {
    const calls: string[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (url: string) => {
      calls.push(url)
      if (url.startsWith('/api/builder-sections?')) return Response.json({ docs: [doc(2, 'New')] })
      if (url.startsWith('/api/builder-sections/1?')) return Response.json(doc(1, 'Old'))
      return new Response('Not found', { status: 404 })
    }) as typeof fetch
    try {
      const sections = createSectionsController('/api', 'builder-sections')
      assert.equal((await sections.find(2))?.label, 'New')
      assert.equal(calls.length, 1, 'a listed section needs no extra request')
      const old = await sections.find('1')
      assert.equal(old?.label, 'Old')
      assert.deepEqual(sections.saved.get()?.map((s) => s.label), ['New', 'Old'])
      assert.equal(await sections.find(9), null)
      assert.equal(await sections.find(9), null)
      assert.equal(calls.filter((url) => url.startsWith('/api/builder-sections/9')).length, 1)
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
