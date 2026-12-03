// Test helper: mounts the editor canvas (`BuilderCanvas`) in happy-dom, as the admin's iframe.
// Not a test file itself (no `.test.ts` ending).

import { createRequire } from 'node:module'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { act, createElement } from 'react'

import type { BlockDefinition, Layout } from '../../core'
import { wrap, type AdminToCanvas, type CanvasInit, type CanvasToAdmin } from '../../protocol'
import type { CanvasServer } from '../render/canvasServerTypes'
import type { BlockComponents } from '../render/types'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

export type CanvasHarnessOptions = {
  blocks: BlockDefinition[]
  components: BlockComponents
  server: CanvasServer
  /** Sent with `init`, after the blocks and the endpoints. */
  init?: Partial<CanvasInit>
  layout: Layout
  /** Answers REST requests the canvas makes (saved sections). Null: the canvas CSS answer. */
  fetch?: (url: string) => Response | null
}

/** Mounts the canvas, sends `init` and the layout, and waits for the server blocks' debounce. */
export async function mountCanvas(t: TestContext, options: CanvasHarnessOptions) {
  const window = new DOMWindow({ url: 'http://localhost:3000/builder-canvas' }) as Window & { happyDOM: { abort(): Promise<void> } }
  const outbox: CanvasToAdmin[] = []
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage(message: { payload: CanvasToAdmin }) { outbox.push(message.payload) } } })
  const saved = new Map<string, PropertyDescriptor | undefined>()
  const set = (key: string, value: unknown) => {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  for (const key of ['window', 'document', 'MessageEvent', 'Node', 'NodeFilter', 'Element', 'HTMLElement', 'getComputedStyle', 'CSS', 'MutationObserver', 'ResizeObserver']) {
    set(key, key === 'window' ? window : Reflect.get(window, key))
  }
  set('requestAnimationFrame', window.requestAnimationFrame.bind(window))
  set('cancelAnimationFrame', window.cancelAnimationFrame.bind(window))
  set('IS_REACT_ACT_ENVIRONMENT', true)
  set('fetch', async (url: string) => options.fetch?.(String(url)) ?? new Response(JSON.stringify({ version: 1, entry: '', stylesheets: {}, plugins: [] })))
  // happy-dom has no layout engine: every element gets a box.
  const box = { x: 0, y: 0, width: 100, height: 30, top: 0, left: 0, right: 100, bottom: 30 }
  const element = Reflect.get(window, 'HTMLElement').prototype
  element.getClientRects = () => [box]
  element.getBoundingClientRect = () => ({ ...box, toJSON: () => box })
  const { createRoot } = await import('react-dom/client')
  const { BuilderCanvas } = await import('./BuilderCanvas')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container, { onCaughtError() {} })
  t.after(async () => {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const { blocks, components, server } = options
  await act(async () => root.render(createElement(BuilderCanvas, { blocks, components, server })))
  const send = async (message: AdminToCanvas) => {
    await act(async () => {
      const event = new MessageEvent('message', { data: wrap(message), origin: window.location.origin })
      Object.defineProperty(event, 'source', { value: window.parent })
      window.dispatchEvent(event)
    })
  }
  await send({ type: 'init', init: { blocks, cssEndpoint: '/api/css', api: '/api', document: { collection: 'pages', id: 1 }, ...options.init } })
  await send({ type: 'layout', layout: options.layout })
  // The server blocks store waits 250 ms (debounce) before it asks.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 400)))
  return { window, container, outbox, send }
}
