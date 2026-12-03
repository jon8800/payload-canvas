import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import { createElement } from 'react'

import { sectionRefBlock } from '../../blocks/builtins/sectionRef'
import type { Block, BlockDefinition } from '../../core'
import type { CanvasServer, CanvasServerRequest } from '../render/canvasServerTypes'
import { mountCanvas } from './harness.test-data'

/** The saved section "Contact": one block that has no client component (the canvas server renders it). */
const SECTION = { id: 42, title: 'Contact', blocks: [{ id: 'c1', type: 'contact', props: { heading: 'Say hello' } }] }

async function setup(t: TestContext, layoutBlocks: Block[]) {
  const requests: CanvasServerRequest[] = []
  const server: CanvasServer = async (request) => {
    requests.push(request)
    if (request.kind !== 'blocks') return { kind: 'pageData', data: {} }
    const results = Object.fromEntries(
      request.blocks.map(({ key, block }) => [key, { node: createElement('section', { 'data-from-server': block.id }, String(block.props?.heading)) }]),
    )
    return { kind: 'blocks', results }
  }
  const blocks: BlockDefinition[] = [
    { type: 'contact', label: 'Contact', fields: [{ name: 'heading', type: 'text' }] },
    sectionRefBlock('builder-sections'),
  ]
  // `contact` has no client component: the canvas asks the server for it.
  const canvas = await mountCanvas(t, {
    blocks,
    components: {},
    server,
    init: { savedSections: 'builder-sections' },
    layout: { version: 1, blocks: layoutBlocks },
    fetch: (url) => (url.startsWith('/api/builder-sections?') ? new Response(JSON.stringify({ docs: [SECTION] })) : null),
  })
  return { container: canvas.container, requests }
}

describe('server blocks inside a live saved section', () => {
  it('asks the server for the section block and shows its output', async (t) => {
    const canvas = await setup(t, [{ id: 'ref', type: 'sectionRef', props: { section: 42 } }])
    const sent = canvas.requests.flatMap((request) => (request.kind === 'blocks' ? request.blocks.map((item) => item.block) : []))
    assert.deepEqual(sent.map((block) => block.id), ['ref_c1'])
    assert.equal(sent[0]?.props?.heading, 'Say hello')
    const output = canvas.container.querySelector('[data-from-server="ref_c1"]')
    assert.equal(output?.textContent, 'Say hello')
    assert.equal(canvas.container.querySelector('[data-builder-server="loading"]'), null)
  })

  it('still asks for server blocks on the page itself', async (t) => {
    const canvas = await setup(t, [
      { id: 'own', type: 'contact', props: { heading: 'On the page' } },
      { id: 'ref', type: 'sectionRef', props: { section: 42 } },
    ])
    const sent = canvas.requests.flatMap((request) => (request.kind === 'blocks' ? request.blocks.map((item) => item.block.id) : []))
    assert.deepEqual(sent.toSorted(), ['own', 'ref_c1'])
    assert.equal(canvas.container.querySelector('[data-from-server="own"]')?.textContent, 'On the page')
    assert.equal(canvas.container.querySelector('[data-from-server="ref_c1"]')?.textContent, 'Say hello')
  })
})
