// A field that suspends inside the editor (Payload's Lexical field) must not close the live session.
//
// In development (Strict Mode), React runs every effect inside a Suspense boundary again when the
// boundary shows its content after waiting. If the boundary that waits is above the editor, that
// includes the live session: it closes, the editor shows its loading state, the panels mount
// again, and the field suspends again. The admin's form editor reloaded about twice a second.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { it, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { act, createElement, StrictMode, Suspense, use, useEffect, useRef, useState, type ReactNode } from 'react'

import { EMPTY_LAYOUT } from '../../../core'
import { useMultiplayer } from '../live/useMultiplayer'
import type { Runtime } from '../runtime'
import { createEditorStore } from '../store'
import { createValueStore, useValueSelector } from '../valueStore'
import { EditorBody } from './EditorBody'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

const SESSION = { sessionId: 'session-1', seq: 0, savedSeq: 0, layout: EMPTY_LAYOUT, collaborators: [], self: { clientId: 'me', name: 'Me', type: 'user', color: '#000' } }

/** Waits until the server answers, then renders. Each mount waits again. */
function Waiting({ answer }: { answer: Promise<void> }) {
  use(answer)
  return createElement('p', null, 'Rich text')
}

/**
 * Like Payload's `RenderLexical`: after mounting it asks the server for the field and renders the
 * answer, a component that suspends until its client code has loaded.
 */
function SuspendingField({ onAsk }: { onAsk: () => void }) {
  const [field, setField] = useState<ReactNode>(null)
  // `RenderLexical` asks once per mount, also when Strict Mode runs the effect again.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    onAsk()
    const answer = new Promise<void>((resolve) => setTimeout(resolve, 5))
    setField(createElement(Waiting, { answer }))
  }, [onAsk])
  return field
}

/** The editor's shape: the live session, then the body once the first session arrived. */
function EditorShape({ runtime, onAsk, boundary }: { runtime: Runtime; onAsk: () => void; boundary: boolean }) {
  useMultiplayer(runtime, { docId: 1 })
  const ready = useValueSelector(runtime.live, (live) => Boolean(live?.self))
  if (!ready) return createElement('div', null, 'Loading the editor')
  const field = createElement(SuspendingField, { onAsk })
  return boundary ? createElement(EditorBody, { fallback: 'Loading the panels' }, field) : createElement('div', null, field)
}

/** Lets React run effects (it runs them when an `act` ends) and timers for `ticks` × 10 ms. */
async function wait(ticks: number) {
  for (let i = 0; i < ticks; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
}

async function openEditor(t: TestContext, boundary: boolean) {
  const window = new DOMWindow({ url: 'http://localhost:3000/admin' }) as Window & { happyDOM: { abort(): Promise<void> } }
  const saved = new Map<string, PropertyDescriptor | undefined>()
  const set = (key: string, value: unknown) => {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  for (const key of ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement']) set(key, key === 'window' ? window : Reflect.get(window, key))
  set('IS_REACT_ACT_ENVIRONMENT', true)
  set('fetch', async () => new Response('{}'))
  const sources: TestSource[] = []
  class TestSource extends EventTarget {
    constructor(public url: string) {
      super()
      sources.push(this)
      // The server sends the session as soon as the stream opens.
      setTimeout(() => this.dispatchEvent(new MessageEvent('session', { data: JSON.stringify(SESSION) })), 1)
    }
    close() {}
  }
  set('EventSource', TestSource)
  const runtime = {
    config: { collection: 'forms', liveEndpoint: '/api/builder/live' },
    store: createEditorStore(EMPTY_LAYOUT),
    live: createValueStore(null), peers: createValueStore(new Map()), cursors: createValueStore(new Map()),
    follow: createValueStore(null), pointer: createValueStore(null), frame: createValueStore({ width: 100, zoom: 1 }),
  } as unknown as Runtime
  const { createRoot } = await import('react-dom/client')
  const container = window.document.body.appendChild(window.document.createElement('div'))
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const mounts = { count: 0 }
  const onAsk = () => {
    mounts.count++
  }
  // The admin page's own boundary, above the editor. Next.js renders in Strict Mode in development.
  const page = createElement(StrictMode, null, createElement(Suspense, { fallback: 'Loading the page' }, createElement(EditorShape, { runtime, onAsk, boundary })))
  await act(async () => root.render(page))
  // Time for the streams, the field and its answer.
  await wait(20)
  return { sources, mounts, runtime, container }
}

it('keeps the live session open while a field in the panels suspends', async (t) => {
  const { sources, mounts, runtime, container } = await openEditor(t, true)
  // Strict Mode runs the first effects twice: at most two streams.
  assert.ok(sources.length <= 2, `one event stream (two in Strict Mode), saw ${sources.length}`)
  assert.equal(mounts.count, 1, 'the field asked the server once')
  const before = { streams: sources.length, loads: mounts.count }
  await wait(20)
  assert.deepEqual({ streams: sources.length, loads: mounts.count }, before, 'nothing reconnects or loads again')
  assert.ok((runtime.live.get() as { self?: unknown } | null)?.self, 'the editor is still connected')
  assert.match(container.textContent ?? '', /Rich text/)
})

it('without the boundary the page boundary waits, and the editor reconnects again and again', async (t) => {
  // The bug this guards against: proves the test can see it.
  const { sources, mounts } = await openEditor(t, false)
  assert.ok(sources.length > 3, `expected repeated reconnects, saw ${sources.length}`)
  assert.ok(mounts.count > 3, `expected repeated field loads, saw ${mounts.count}`)
})
