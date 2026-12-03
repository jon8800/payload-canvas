import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { builtinBlocks, defaultBlocks } from '../../blocks'
import { checkMotion, motionJsonSchema, progressAt, progressBounds, type ProgressMotion } from '../../core/motion'
import { validateLayout } from '../../core/validate'
import { createCanvasMotion } from '../canvas/motion'
import { mountDom } from '../components/builtins/dom.test-data'
import { Runway } from '../components/builtins/Runway'
import type { BlockComponentProps } from '../render/types'
import { MotionRuntime } from './MotionRuntime'
import { createProgressLoop } from './progress'

const VH = 1000

describe('progress values', () => {
  it('"contain": from the top at the window top to the bottom at the window bottom', () => {
    const p: ProgressMotion = { preset: 'contain' }
    // A 3000 px runway in a 1000 px window pins for 2000 px of scroll.
    assert.equal(progressAt(p, { top: 100, height: 3000 }, VH), 0)
    assert.equal(progressAt(p, { top: 0, height: 3000 }, VH), 0)
    assert.equal(progressAt(p, { top: -1000, height: 3000 }, VH), 0.5)
    assert.equal(progressAt(p, { top: -2000, height: 3000 }, VH), 1)
    assert.equal(progressAt(p, { top: -2500, height: 3000 }, VH), 1)
    // Shorter than the window: while all of it is in view.
    assert.deepEqual(progressBounds('contain', { top: 0, height: 400 }, VH), { from: 600, to: 0 })
  })

  it('"cover", "enter" and "exit"', () => {
    assert.equal(progressAt({ preset: 'cover' }, { top: 1000, height: 1000 }, VH), 0)
    assert.equal(progressAt({ preset: 'cover' }, { top: 0, height: 1000 }, VH), 0.5)
    assert.equal(progressAt({ preset: 'cover' }, { top: -1000, height: 1000 }, VH), 1)
    assert.equal(progressAt({ preset: 'enter' }, { top: 750, height: 500 }, VH), 0.5)
    assert.equal(progressAt({ preset: 'exit' }, { top: -250, height: 500 }, VH), 0.5)
  })

  it('start and end move the range; curves bend it', () => {
    const box = { top: -1000, height: 3000 }
    assert.equal(progressAt({ preset: 'contain', start: 500 }, box, VH), 1 / 3)
    assert.equal(progressAt({ preset: 'contain', end: -1000 }, box, VH), 1)
    assert.equal(progressAt({ preset: 'contain', curve: 'ease-in' }, box, VH), 0.125)
    assert.equal(progressAt({ preset: 'contain', curve: 'ease-out' }, box, VH), 0.875)
    assert.equal(progressAt({ preset: 'contain', curve: 'ease-in-out' }, box, VH), 0.5)
    // An empty range is a step.
    assert.equal(progressAt({ preset: 'contain', end: -2000 }, { top: -1000, height: 3000 }, VH), 1)
    assert.equal(progressAt({ preset: 'contain', end: -2000 }, { top: 10, height: 3000 }, VH), 0)
  })

  it('is a motion kind: checked, canonical, in the JSON Schema', () => {
    assert.deepEqual(checkMotion({ progress: { preset: 'contain', name: '--grow', curve: 'ease-out', start: -200 } }), {
      progress: { preset: 'contain', name: '--grow', curve: 'ease-out', start: -200 },
    })
    assert.match(String(checkMotion({ progress: { preset: 'contain', name: 'grow' } })), /custom property name/)
    assert.match(String(checkMotion({ progress: { preset: 'sideways' } })), /must be one of/)
    assert.match(String(checkMotion({ progress: { preset: 'cover', curve: 'spring' } })), /must be one of/)
    const schema = motionJsonSchema() as { properties: Record<string, unknown> }
    assert.ok(schema.properties.progress)
  })
})

/** A window with a frame queue we run by hand, an IntersectionObserver we drive, and counted rect reads. */
function fakeWindow(count = 3) {
  const frames: Array<() => void> = []
  const listeners = new Map<string, Set<() => void>>()
  let observerCallback: ((records: Array<{ target: unknown; isIntersecting: boolean }>) => void) | null = null
  const observed = new Set<unknown>()
  let reads = 0
  let scroll = 0
  const elements = Array.from({ length: count }, (_, i) => {
    const props = new Map<string, string>()
    return {
      offset: 1000 + i * 4000,
      style: {
        setProperty: (name: string, value: string) => props.set(name, value),
        removeProperty: (name: string) => props.delete(name),
      },
      props,
      getBoundingClientRect() {
        reads++
        return { top: this.offset - scroll, height: 3000 }
      },
    }
  })
  const win = {
    innerHeight: VH,
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
    cancelAnimationFrame: () => {},
    addEventListener: (type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener: (type: string, fn: () => void) => listeners.get(type)?.delete(fn),
    IntersectionObserver: class {
      constructor(callback: typeof observerCallback) {
        observerCallback = callback
      }
      observe(el: unknown) {
        observed.add(el)
      }
      unobserve(el: unknown) {
        observed.delete(el)
      }
      disconnect() {
        observed.clear()
      }
    },
  }
  return {
    win: win as unknown as Window,
    elements,
    intersect: (records: Array<{ target: unknown; isIntersecting: boolean }>) => observerCallback?.(records),
    scrollTo(y: number) {
      scroll = y
      for (const fn of listeners.get('scroll') ?? []) fn()
    },
    runFrames() {
      const now = frames.splice(0)
      for (const fn of now) fn()
      return now.length
    },
    get reads() {
      return reads
    },
    resetReads() {
      reads = 0
    },
    listeners,
    observed,
  }
}

describe('the progress loop', () => {
  it('one frame per scroll burst, one rect per block near the window, values only when they change', () => {
    const w = fakeWindow(3)
    const loop = createProgressLoop(w.win, false)
    for (const el of w.elements) loop.add(el as unknown as HTMLElement, { preset: 'contain' })
    // The first value is written at once (one read each).
    assert.equal(w.reads, 3)
    assert.equal(w.elements[0].props.get('--scroll-progress'), '0.0000')
    // Only the first block is near the window.
    w.intersect([{ target: w.elements[0], isIntersecting: true }])
    w.runFrames()
    w.resetReads()
    for (let i = 0; i < 10; i++) w.scrollTo(2000)
    assert.equal(w.runFrames(), 1, 'ten scroll events, one frame')
    assert.equal(w.reads, 1, 'one rect read for the one active block')
    assert.equal(w.elements[0].props.get('--scroll-progress'), '0.5000')
    // The same place again writes nothing new.
    w.scrollTo(2000)
    w.runFrames()
    assert.equal(w.elements[0].props.get('--scroll-progress'), '0.5000')
    // A block that leaves gets its last value once and is not read again.
    w.scrollTo(4000)
    w.runFrames()
    w.intersect([{ target: w.elements[0], isIntersecting: false }])
    assert.equal(w.elements[0].props.get('--scroll-progress'), '1.0000')
    w.resetReads()
    w.scrollTo(4100)
    assert.equal(w.runFrames(), 0, 'no frame without an active block')
    assert.equal(w.reads, 0)
    loop.stop()
    assert.equal(w.elements[0].props.size, 0)
    assert.equal(w.listeners.get('scroll')?.size ?? 0, 0)
  })

  it('50 active blocks: still one frame, and 50 reads in it', () => {
    const w = fakeWindow(50)
    const loop = createProgressLoop(w.win, false)
    for (const el of w.elements) loop.add(el as unknown as HTMLElement, { preset: 'cover', name: '--p' })
    w.intersect(w.elements.map((el) => ({ target: el, isIntersecting: true })))
    w.runFrames()
    w.resetReads()
    for (let i = 0; i < 30; i++) w.scrollTo(i * 10)
    assert.equal(w.runFrames(), 1)
    assert.equal(w.reads, 50)
    loop.stop()
  })

  it('reduced motion: every value is 1, nothing listens', () => {
    const w = fakeWindow(2)
    const loop = createProgressLoop(w.win, true)
    for (const el of w.elements) loop.add(el as unknown as HTMLElement, { preset: 'contain', name: '--grow' })
    assert.deepEqual(w.elements.map((el) => el.props.get('--grow')), ['1.0000', '1.0000'])
    assert.equal(w.listeners.get('scroll')?.size ?? 0, 0)
    assert.equal(w.observed.size, 0)
    loop.stop()
  })
})

function runwayInput(props: Record<string, unknown>, extra: Partial<BlockComponentProps> = {}): BlockComponentProps {
  return {
    block: { id: 'r', type: 'stickyRunway' },
    props,
    className: 'bg-black',
    slots: { children: createElement('p', null, 'Pinned') },
    attributes: {},
    partAttributes: { children: { className: 'flex items-center builder-css' } },
    mode: 'site',
    ...extra,
  }
}

/** The element types the runway renders as its direct children. */
const kids = (mode: 'site' | 'canvas') => {
  const el = Runway(runwayInput({}, { mode })) as ReactElement<{ children: ReactNode }>
  return Children.toArray(el.props.children).filter(isValidElement).map((child) => child.type)
}

describe('the sticky runway', () => {
  it('renders the runway, the pinned part and its own "contain" progress', () => {
    const html = renderToStaticMarkup(createElement(Runway, runwayInput({ length: '300vh', top: '4rem' })))
    assert.match(html, /data-motion="\{&quot;progress&quot;:\{&quot;preset&quot;:&quot;contain&quot;\}\}"/)
    assert.match(html, /data-runway="" class="bg-black" style="--runway-length:300vh;--runway-top:4rem"/)
    assert.match(html, /<div class="flex items-center builder-css" data-runway-pin=""><p>Pinned<\/p><\/div>/)
  })

  it('keeps the block’s own motion and progress, and ignores a bad top or length', () => {
    const motion = { enter: { preset: 'fade' }, progress: { preset: 'cover', name: '--grow' } }
    const html = renderToStaticMarkup(
      createElement(Runway, runwayInput({ length: '1337vh', top: 'calc(1px);color:red' }, { attributes: { 'data-motion': JSON.stringify(motion) } })),
    )
    assert.match(html, /&quot;preset&quot;:&quot;cover&quot;,&quot;name&quot;:&quot;--grow&quot;/)
    assert.match(html, /&quot;enter&quot;/)
    assert.match(html, /style="--runway-length:200vh"/)
  })

  it('starts the motion runtime on the site only', () => {
    assert.ok(kids('site').includes(MotionRuntime))
    assert.ok(!kids('canvas').includes(MotionRuntime))
  })

  it('is a built-in whose example validates', () => {
    const blocks = [...defaultBlocks(), ...builtinBlocks({ include: ['stickyRunway'] })]
    const def = blocks.find((b) => b.type === 'stickyRunway')!
    assert.equal(def.slots?.children.styles, true)
    const layout = { version: 1, blocks: [{ id: 'r', ...def.ai!.example, slots: { children: [{ id: 'i', type: 'image', className: 'size-full' }] } }] }
    assert.deepEqual(validateLayout(layout, blocks), [])
  })
})

describe('scrubbing on the canvas', () => {
  it('writes the value to the block’s progress property and removes it again', async (t) => {
    const dom = await mountDom(t)
    const g = globalThis as Record<string, unknown>
    g.requestAnimationFrame ??= (fn: () => void) => setTimeout(fn, 0)
    g.cancelAnimationFrame ??= (id: number) => clearTimeout(id)
    g.CSS ??= { escape: (s: string) => s }
    const el = dom.window.document.createElement('div')
    el.setAttribute('data-block-id', 'r')
    el.setAttribute('data-motion', JSON.stringify({ progress: { preset: 'contain', name: '--grow' } }))
    dom.window.document.body.append(el)
    const canvas = createCanvasMotion(() => undefined)
    canvas.scrub('r', 0.42)
    assert.equal(el.style.getPropertyValue('--grow'), '0.4200')
    canvas.scrub('r', 7)
    assert.equal(el.style.getPropertyValue('--grow'), '1.0000')
    canvas.scrub('r', null)
    assert.equal(el.style.getPropertyValue('--grow'), '')
    canvas.dispose()
  })
})
