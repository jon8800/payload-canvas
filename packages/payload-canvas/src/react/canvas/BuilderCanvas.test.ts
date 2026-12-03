import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { act, createElement, lazy, Suspense, type ReactNode } from 'react'

import type { BlockDefinition } from '../../core'
import { wrap, type AdminToCanvas, type CanvasToAdmin } from '../../protocol'
import { LayoutOutlet } from '../render/LayoutOutlet'
import type { CanvasServer, CanvasServerResponse } from '../render/canvasServerTypes'
import type { BlockComponentProps } from '../render/types'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function TestBlock({ attributes }: BlockComponentProps) {
  return createElement('p', { ...attributes, 'data-test-layout': '' }, 'Layout content')
}

function BrokenFrame(): ReactNode { throw new Error('Broken frame') }

function frame(title = 'Old'): CanvasServerResponse {
  return {
    kind: 'frame', values: { title },
    node: createElement('main', null,
      createElement('header', { 'data-builder-region': 'header', hidden: true },
        createElement('h1', { 'data-builder-text': 'title' }, title)),
      createElement('header', { 'data-builder-region': 'header' },
        createElement('h1', { 'data-builder-text': 'title' }, title)),
      createElement(LayoutOutlet)),
  }
}

async function setup(t: TestContext, getFrame: () => Promise<CanvasServerResponse>, options: { frameOnly?: boolean } = {}) {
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
  set('fetch', async () => new Response(JSON.stringify({ version: 1, entry: '', stylesheets: {}, plugins: [] })))
  // happy-dom has no layout engine. Hidden ancestors have no box; other elements have one.
  Reflect.get(window, 'HTMLElement').prototype.getClientRects = function (this: HTMLElement) {
    return this.closest('[hidden]') ? [] : [{ x: 0, y: 0, width: 100, height: 30, top: 0, left: 0, right: 100, bottom: 30 }]
  }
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
  const server: CanvasServer = async (request) => request.kind === 'frame' ? getFrame() : { kind: 'pageData', data: {} }
  const blocks: BlockDefinition[] = [{ type: 'test', label: 'Test', fields: [] }]
  await act(async () => root.render(createElement(BuilderCanvas, { blocks, components: { test: TestBlock }, server })))
  const send = async (message: AdminToCanvas) => {
    await act(async () => {
      const event = new MessageEvent('message', { data: wrap(message), origin: window.location.origin })
      Object.defineProperty(event, 'source', { value: window.parent })
      window.dispatchEvent(event)
    })
  }
  await send({ type: 'init', init: {
    blocks, cssEndpoint: '/api/css', api: '/api', document: { collection: 'pages', id: 1 },
    ...(options.frameOnly
      ? { frame: true }
      : { regions: [{ name: 'header', label: 'Header', fields: [{ path: 'title', label: 'Title', tabs: [], field: { name: 'title', type: 'text' } }] }] }),
  } })
  await send({ type: 'layout', layout: { version: 1, blocks: [{ id: 'one', type: 'test' }] } })
  return { window, container, send, outbox, layouts: () => container.querySelectorAll('[data-test-layout]') }
}

describe('canvas frame lifecycle', () => {
  it('uses the retained value when a region is edited again before its saved frame arrives', async (t) => {
    let answer = frame()
    const canvas = await setup(t, async () => answer)
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!.textContent = 'One'
    await canvas.send({ type: 'inlineStop' })
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    const start = canvas.outbox.filter((message) => message.type === 'inlineStart').at(-1)!
    assert.equal(start.base, 'One')
    canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!.textContent = 'One more'
    await canvas.send({ type: 'inlineStop' })
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineChange').at(-1)?.value, 'One more')
    // A refused save or server hook can return the original value. Retained DOM must restore fully.
    answer = frame('Old')
    await canvas.send({ type: 'frameRefresh' })
    assert.equal(canvas.container.querySelector('header:not([hidden]) h1')?.textContent, 'Old')
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineStart').at(-1)?.base, 'Old')
  })

  it('accepts the saved frame after a second region session with no typing', async (t) => {
    const saved = deferred<CanvasServerResponse>()
    let calls = 0
    const canvas = await setup(t, async () => ++calls === 1 ? frame() : saved.promise)
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!.textContent = 'One'
    await canvas.send({ type: 'inlineStop' })
    await canvas.send({ type: 'frameRefresh' })
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    await canvas.send({ type: 'inlineStop' })
    await act(async () => saved.resolve(frame('One')))
    assert.equal(canvas.container.querySelector('header[hidden] h1')?.textContent, 'One', 'the new frame replaced both copies')
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineChange').length, 1)
  })

  it('keeps an empty retained value and accepts a saved frame that arrives during re-entry', async (t) => {
    let answer = frame()
    const canvas = await setup(t, async () => answer)
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!.textContent = ''
    await canvas.send({ type: 'inlineStop' })
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineStart').at(-1)?.base, '')
    answer = frame('')
    await canvas.send({ type: 'frameRefresh' })
    await canvas.send({ type: 'inlineStop' })
    assert.equal(canvas.container.querySelector('header[hidden] h1')?.textContent, '')
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineChange').length, 1)
  })

  it('drops retained values when the accepted frame changes locale', async (t) => {
    let answer = frame('English')
    const canvas = await setup(t, async () => answer)
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!.textContent = 'Unsaved English'
    await canvas.send({ type: 'inlineStop' })
    answer = frame('Français')
    await canvas.send({ type: 'locale', locale: 'fr' })
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    assert.equal(canvas.outbox.filter((message) => message.type === 'inlineStart').at(-1)?.base, 'Français')
    assert.equal(canvas.container.querySelector('[data-builder-editing]')?.textContent, 'Français')
  })

  it('keeps the error fallback layout mounted while a frame retry is pending', async (t) => {
    const retry = deferred<CanvasServerResponse>()
    let calls = 0
    const canvas = await setup(t, async () => ++calls === 1 ? { kind: 'error', error: 'Offline' } : retry.promise)
    assert.equal(canvas.layouts().length, 1)
    const original = canvas.layouts()[0]
    await canvas.send({ type: 'frameRefresh' })
    assert.equal(canvas.layouts()[0], original)
    assert.match(canvas.container.textContent!, /Offline/)
    await act(async () => retry.resolve(frame()))
    assert.equal(canvas.layouts().length, 1)
    assert.doesNotMatch(canvas.container.textContent!, /Offline/)
  })

  it('removes the fallback when a delayed Suspense outlet mounts, and restores it after unmount', async (t) => {
    const loaded = deferred<{ default: () => ReactNode }>()
    const DelayedOutlet = lazy(() => loaded.promise)
    let node: ReactNode = createElement(Suspense, { fallback: createElement('span', null, 'Waiting') }, createElement(DelayedOutlet))
    const canvas = await setup(t, async () => ({ kind: 'frame', values: {}, node }))
    assert.equal(canvas.layouts().length, 1)
    assert.ok(canvas.container.querySelector('[data-builder-outlet-fallback]'))
    await act(async () => loaded.resolve({ default: LayoutOutlet }))
    assert.equal(canvas.layouts().length, 1)
    assert.equal(canvas.container.querySelector('[data-builder-outlet-fallback]'), null)
    node = createElement('div', null, 'No outlet')
    await canvas.send({ type: 'frameRefresh' })
    assert.equal(canvas.layouts().length, 1)
    assert.ok(canvas.container.querySelector('[data-builder-outlet-fallback]'))
  })

  it('starts region editing on the visible copy and discards frames made before its final text', async (t) => {
    let answer = frame()
    const canvas = await setup(t, async () => answer)
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    const edited = canvas.container.querySelector<HTMLElement>('[data-builder-editing]')
    assert.ok(edited)
    assert.equal(edited.closest('[hidden]'), null)
    edited.textContent = 'New'
    await canvas.send({ type: 'frameRefresh' })
    await canvas.send({ type: 'inlineStop' })
    assert.equal(edited.textContent, 'New')
    assert.ok(edited.isConnected)
    answer = frame('New')
    await canvas.send({ type: 'frameRefresh' })
    assert.equal(canvas.container.querySelector('header:not([hidden]) h1')?.textContent, 'New')
    assert.equal(canvas.layouts().length, 1)
  })

  it('shows the layout once when the frame throws while rendering', async (t) => {
    const canvas = await setup(t, async () => ({ kind: 'frame', node: createElement(BrokenFrame), values: {} }))
    assert.equal(canvas.layouts().length, 1)
    assert.match(canvas.container.textContent!, /Broken frame/)
    assert.equal(canvas.container.querySelector('[data-builder-outlet-fallback]'), null)
  })

  it('ignores an old frame that finishes after region editing ends', async (t) => {
    const old = deferred<CanvasServerResponse>()
    let calls = 0
    const canvas = await setup(t, async () => ++calls === 2 ? old.promise : frame())
    await canvas.send({ type: 'inlineStart', id: '', region: 'header' })
    const edited = canvas.container.querySelector<HTMLElement>('[data-builder-editing]')!
    edited.textContent = 'New'
    await canvas.send({ type: 'frameRefresh' })
    await canvas.send({ type: 'inlineStop' })
    await act(async () => old.resolve(frame()))
    assert.equal(edited.textContent, 'New')
    assert.ok(edited.isConnected)
  })
})

const partFrame = (label = 'Site header'): CanvasServerResponse => ({
  kind: 'frame', values: {},
  node: createElement('div', null,
    createElement('style', { 'data-builder-css': '', dangerouslySetInnerHTML: { __html: '.x{}' } }),
    createElement('nav', { className: 'hidden md:flex builder-css', 'data-test-part': '' }, label),
    createElement(LayoutOutlet)),
})

describe('canvas page frame without regions (frame: true)', () => {

  it('waits for the frame before it shows the layout', async (t) => {
    const first = deferred<CanvasServerResponse>()
    const canvas = await setup(t, () => first.promise, { frameOnly: true })
    assert.equal(canvas.layouts().length, 0, 'no bare layout before the frame')
    await act(async () => first.resolve(partFrame()))
    assert.equal(canvas.layouts().length, 1)
    assert.ok(canvas.container.querySelector('[data-test-part]'))
  })

  it('switches the frame\'s own generated CSS off and compiles its classes with the page', async (t) => {
    const canvas = await setup(t, async () => partFrame(), { frameOnly: true })
    const style = canvas.container.querySelector<HTMLStyleElement>('style[data-builder-css]:not([data-builder-layout] style)')!
    assert.ok(style)
    assert.equal(style.media, 'not all')
    const { frameClassKey, frameStyles } = await import('./BuilderCanvas')
    assert.equal(frameClassKey(canvas.container), 'hidden md:flex')
    assert.deepEqual(frameStyles(canvas.container), [style])
  })

  it('asks for the frame again when the tab becomes visible', async (t) => {
    let calls = 0
    let label = 'Old header'
    const canvas = await setup(t, async () => {
      calls++
      return partFrame(label)
    }, { frameOnly: true })
    const before = calls
    label = 'New header'
    await act(async () => {
      canvas.window.document.dispatchEvent(new (Reflect.get(canvas.window, 'Event') as typeof Event)('visibilitychange'))
    })
    assert.equal(calls, before + 1)
    assert.equal(canvas.container.querySelector('[data-test-part]')?.textContent, 'New header')
  })
})

describe('observedElements', () => {
  it('observes the children of a display: contents block instead of the block', async () => {
    const window = new DOMWindow()
    const root = window.document.createElement('div')
    root.innerHTML = '<div data-block-id="a"></div><div data-block-id="ref" style="display: contents"><section id="x"></section><p id="y"></p></div>'
    const { observedElements } = await import('./BuilderCanvas')
    const ids = observedElements(root as unknown as ParentNode).map((el) => el.getAttribute('data-block-id') ?? el.id)
    assert.deepEqual(ids, ['a', 'x', 'y'])
    await window.happyDOM.abort()
  })
})

describe('editor placeholders on dark grounds', () => {
  it('mix currentColor instead of fixed black', async () => {
    const { EDITOR_CSS } = await import('./BuilderCanvas')
    assert.doesNotMatch(EDITOR_CSS, /rgb\(0 0 0/)
    const rule = (selector: string) => EDITOR_CSS.slice(EDITOR_CSS.indexOf(`${selector} {`), EDITOR_CSS.indexOf('}', EDITOR_CSS.indexOf(`${selector} {`)))
    assert.match(rule('[data-slot-empty]'), /currentColor 25%/)
    assert.match(rule("[data-builder-server='loading']"), /currentColor/)
    assert.match(rule('[data-builder-server]'), /color: color-mix\(in srgb, currentColor 70%/)
  })
})
