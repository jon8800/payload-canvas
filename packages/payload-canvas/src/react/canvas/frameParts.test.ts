import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement as h } from 'react'

import type { BlockDefinition, CanvasMeasurement } from '../../core'
import type { CanvasServer, CanvasServerRequest } from '../render/canvasServerTypes'
import { LayoutOutlet } from '../render/LayoutOutlet'
import { PART_ATTRIBUTE, PART_ID_ATTRIBUTE, PART_LABEL_ATTRIBUTE } from '../render/regions'
import type { BlockComponentProps } from '../render/types'
import { mountCanvas } from './harness.test-data'

function TestBlock({ attributes }: BlockComponentProps) {
  return h('p', { ...attributes, 'data-test-layout': '' }, 'Layout content')
}

const part = (id: string, label: string, tag: string) =>
  h(tag, { [PART_ATTRIBUTE]: 'template-parts', [PART_ID_ATTRIBUTE]: id, [PART_LABEL_ATTRIBUTE]: label }, label)

describe('page frame without regions (`frame: true`)', () => {
  it('asks for the frame and measures its parts', async (t) => {
    const requests: CanvasServerRequest[] = []
    const server: CanvasServer = async (request) => {
      requests.push(request)
      if (request.kind !== 'frame') return { kind: 'pageData', data: {} }
      return { kind: 'frame', values: {}, node: h('div', null, part('1', 'Header', 'header'), h(LayoutOutlet), part('2', 'Footer', 'footer')) }
    }
    const blocks: BlockDefinition[] = [{ type: 'test', label: 'Test', fields: [] }]
    const canvas = await mountCanvas(t, {
      blocks,
      components: { test: TestBlock },
      server,
      init: { frame: true },
      layout: { version: 1, blocks: [{ id: 'one', type: 'test' }] },
    })
    assert.ok(requests.some((request) => request.kind === 'frame'))
    assert.equal(canvas.container.querySelector('header')?.textContent, 'Header')
    assert.equal(canvas.container.querySelectorAll('[data-test-layout]').length, 1)
    const measurements = canvas.outbox.flatMap((message) => (message.type === 'measure' ? [message.measurement as CanvasMeasurement] : []))
    const parts = measurements.at(-1)?.parts ?? []
    assert.deepEqual(
      parts.map(({ collection, id, label }) => ({ collection, id, label })),
      [
        { collection: 'template-parts', id: '1', label: 'Header' },
        { collection: 'template-parts', id: '2', label: 'Footer' },
      ],
    )
  })

  it('asks for no frame without regions and without `frame`', async (t) => {
    const requests: CanvasServerRequest[] = []
    const server: CanvasServer = async (request) => {
      requests.push(request)
      return { kind: 'pageData', data: {} }
    }
    const blocks: BlockDefinition[] = [{ type: 'test', label: 'Test', fields: [] }]
    await mountCanvas(t, { blocks, components: { test: TestBlock }, server, layout: { version: 1, blocks: [{ id: 'one', type: 'test' }] } })
    assert.ok(!requests.some((request) => request.kind === 'frame'))
  })
})
