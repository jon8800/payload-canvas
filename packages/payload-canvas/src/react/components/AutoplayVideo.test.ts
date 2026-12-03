import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { act, createElement } from 'react'
import { AutoplayVideo, type AutoplayVideoProps } from './AutoplayVideo'
import { PHONE_MEDIA, REDUCED_MOTION } from './videoPlayback'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

type Query = { matches: boolean; listeners: Set<() => void> }

/** A browser page with the given screen and motion setting. `loaded` false: the `load` event is still to come. */
async function mount(t: TestContext, props: Partial<AutoplayVideoProps>, page: { phone?: boolean; reducedMotion?: boolean; loaded?: boolean } = {}) {
  const window = new DOMWindow({ url: 'http://localhost:3000/' }) as Window & { Event: typeof Event; happyDOM: { abort(): Promise<void> } }
  const queries: Record<string, Query> = {
    [PHONE_MEDIA]: { matches: page.phone === true, listeners: new Set() },
    [REDUCED_MOTION]: { matches: page.reducedMotion === true, listeners: new Set() },
  }
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => {
      const entry = queries[query]!
      return {
        get matches() {
          return entry.matches
        },
        addEventListener: (_: string, listener: () => void) => entry.listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => entry.listeners.delete(listener),
      }
    },
  })
  // The test decides when the browser is idle and when the page has loaded.
  const idleCallbacks = new Map<number, () => void>()
  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: (run: () => void) => (idleCallbacks.set(idleCallbacks.size + 1, run), idleCallbacks.size) })
  Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: (id: number) => void idleCallbacks.delete(id) })
  // And when the browser paints a frame.
  let frameId = 0
  const frameCallbacks = new Map<number, () => void>()
  Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, value: (run: () => void) => (frameCallbacks.set(++frameId, run), frameId) })
  Object.defineProperty(window, 'cancelAnimationFrame', { configurable: true, value: (id: number) => void frameCallbacks.delete(id) })
  const runFrame = () => {
    const runs = [...frameCallbacks.values()]
    frameCallbacks.clear()
    for (const run of runs) run()
  }
  Object.defineProperty(window.document, 'readyState', { configurable: true, get: () => (page.loaded === false ? 'interactive' : 'complete') })
  const loadListeners = new Set<() => void>()
  const addEventListener = window.addEventListener.bind(window)
  const removeEventListener = window.removeEventListener.bind(window)
  Object.defineProperty(window, 'addEventListener', {
    configurable: true,
    value: (type: string, listener: () => void, options?: unknown) => (type === 'load' ? void loadListeners.add(listener) : addEventListener(type, listener, options as never)),
  })
  Object.defineProperty(window, 'removeEventListener', {
    configurable: true,
    value: (type: string, listener: () => void) => (type === 'load' ? void loadListeners.delete(listener) : removeEventListener(type, listener)),
  })
  let plays = 0
  let pauses = 0
  const media = (window as unknown as { HTMLMediaElement: { prototype: object } }).HTMLMediaElement.prototype
  Object.defineProperty(media, 'play', { configurable: true, value: () => (plays++, Promise.resolve()) })
  Object.defineProperty(media, 'pause', { configurable: true, value: () => void pauses++ })

  const saved = new Map<string, PropertyDescriptor | undefined>()
  for (const [key, value] of Object.entries({ window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const element = createElement(AutoplayVideo, {
    attributes: {},
    src: '/clip.mp4',
    phoneSrc: '/clip-phone.mp4',
    poster: '/poster.jpg',
    loop: true,
    muted: true,
    controls: false,
    ...props,
  })
  await act(async () => root.render(element))
  const video = () => container.querySelector('video') as HTMLVideoElement
  return {
    window,
    video,
    src: () => video().getAttribute('src'),
    plays: () => plays,
    pauses: () => pauses,
    /** The browser paints one frame: the animation frame callbacks run. */
    frame: () => act(async () => runFrame()),
    /** Pending idle callbacks. */
    idleCount: () => idleCallbacks.size,
    /** The browser paints its next frames and is idle: the frame and idle callbacks run, and so does the next timer tick. */
    idle: () =>
      act(async () => {
        for (let i = 0; i < 3; i++) runFrame()
        const runs = [...idleCallbacks.values()]
        idleCallbacks.clear()
        for (const run of runs) run()
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
      }),
    /** The page's `load` event. */
    load: () =>
      act(async () => {
        const runs = [...loadListeners]
        loadListeners.clear()
        for (const run of runs) run()
      }),
    setReducedMotion: (value: boolean) =>
      act(async () => {
        queries[REDUCED_MOTION]!.matches = value
        for (const listener of Array.from(queries[REDUCED_MOTION]!.listeners)) listener()
      }),
  }
}

describe('AutoplayVideo in the browser', () => {
  it('a phone screen loads the phone copy only, after the page is idle, and plays it', async (t) => {
    const page = await mount(t, {}, { phone: true })
    // Right after mount: the poster, no file.
    assert.equal(page.src(), null)
    assert.equal(page.video().getAttribute('preload'), 'none')
    assert.equal(page.plays(), 0)
    await page.idle()
    assert.equal(page.src(), '/clip-phone.mp4')
    assert.equal(page.video().querySelectorAll('source').length, 0)
    assert.equal(page.plays(), 1)
    assert.equal(page.video().muted, true)
  })

  it('a wide screen loads the main file', async (t) => {
    const page = await mount(t, {}, { phone: false })
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
    assert.equal(page.plays(), 1)
  })

  it('waits for the page to load when it has a poster', async (t) => {
    const page = await mount(t, {}, { loaded: false })
    await page.idle()
    assert.equal(page.src(), null)
    await page.load()
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
  })

  it('waits for a painted frame after load: the poster shows before the video downloads', async (t) => {
    const page = await mount(t, {}, { loaded: false })
    await page.load()
    // The load event can come before the first paint: no idle callback yet.
    assert.equal(page.idleCount(), 0)
    await page.frame()
    assert.equal(page.idleCount(), 0)
    // The second frame runs only after the first one painted.
    await page.frame()
    assert.equal(page.idleCount(), 1)
    assert.equal(page.src(), null)
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
  })

  it('does not wait without a poster: the video would be an empty box', async (t) => {
    const page = await mount(t, { poster: undefined }, { loaded: false })
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
    assert.equal(page.plays(), 1)
  })

  it('reduced motion: a video without controls loads no file; a change of the setting starts it', async (t) => {
    const page = await mount(t, {}, { reducedMotion: true })
    await page.idle()
    assert.equal(page.src(), null)
    assert.equal(page.plays(), 0)
    await page.setReducedMotion(false)
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
    assert.equal(page.plays(), 1)
    await page.setReducedMotion(true)
    assert.ok(page.pauses() > 0)
    assert.equal(page.plays(), 1)
  })

  it('reduced motion: a video with controls gets its file, paused, so the visitor can start it', async (t) => {
    const page = await mount(t, { controls: true }, { reducedMotion: true })
    await page.idle()
    assert.equal(page.src(), '/clip.mp4')
    assert.equal(page.plays(), 0)
  })

  it('a file that cannot play keeps the poster: the other file is never fetched', async (t) => {
    const page = await mount(t, {}, { phone: true })
    await page.idle()
    assert.equal(page.src(), '/clip-phone.mp4')
    await act(async () => void page.video().dispatchEvent(new page.window.Event('error')))
    await page.idle()
    assert.equal(page.src(), '/clip-phone.mp4')
    assert.equal(page.video().getAttribute('poster'), '/poster.jpg')
    assert.equal(page.plays(), 1)
  })
})
