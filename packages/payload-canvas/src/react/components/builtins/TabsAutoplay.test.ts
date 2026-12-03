// The tabs' autoplay, tabs with blocks in them, and the list layout on small screens.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { builtinBlocks, defaultBlocks } from '../../../blocks'
import type { Block } from '../../../core/types'
import { RenderLayout } from '../../render/RenderLayout'
import { eagerComponents } from '../eager.test-data'
import { mountDom, type Dom } from './dom.test-data'
import { autoplayState, type AutoplayInput } from './Tabs'

const blocks = [...defaultBlocks(), ...builtinBlocks()]

const tab = (id: string, label: string | undefined, text: string): Block => ({
  id,
  type: 'tab',
  ...(label ? { props: { label } } : {}),
  slots: { content: [{ id: `${id}_text`, type: 'text', props: { text } }] },
})

function tabs(props: Record<string, unknown> = {}) {
  const block: Block = {
    id: 'tabs',
    type: 'tabs',
    props,
    className: 'flex flex-col',
    partClassName: { list: 'flex gap-1', tab: 'px-4', panel: 'pt-6' },
    slots: { tabs: [tab('one', 'Features', 'All of them.'), tab('two', undefined, 'Free.'), tab('three', 'Help', 'Ask us.')] },
  }
  return (mode: 'site' | 'canvas' = 'site') => createElement(RenderLayout, { layout: { version: 1, blocks: [block] }, blocks, components: eagerComponents, mode })
}

const selected = (root: HTMLElement) => [...root.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute('aria-selected') === 'true')
const shown = (root: HTMLElement) => [...root.querySelectorAll('[role="tabpanel"]')].map((el) => !el.hasAttribute('hidden'))
const pauseButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-tabs-pause]')!

describe('Tabs autoplay rules', () => {
  const base: AutoplayInput = { enabled: true, editor: false, stacked: false, count: 3, choice: null, reduced: false, visible: true, hovered: false, focused: false }

  it('runs while on screen, with no pointer or focus inside', () => {
    assert.equal(autoplayState(base), 'running')
    assert.equal(autoplayState({ ...base, stacked: null }), 'running')
  })

  it('holds off screen, under the pointer and with the focus inside', () => {
    assert.equal(autoplayState({ ...base, visible: false }), 'held')
    assert.equal(autoplayState({ ...base, hovered: true }), 'held')
    assert.equal(autoplayState({ ...base, focused: true }), 'held')
  })

  it('stops after a pick or the pause button; starts paused with reduced motion until the visitor plays it', () => {
    assert.equal(autoplayState({ ...base, choice: 'pause' }), 'paused')
    assert.equal(autoplayState({ ...base, reduced: true }), 'paused')
    assert.equal(autoplayState({ ...base, reduced: true, choice: 'play' }), 'running')
  })

  it('is off when not set, in the editor, as a list, and with one tab', () => {
    assert.equal(autoplayState({ ...base, enabled: false }), 'off')
    assert.equal(autoplayState({ ...base, editor: true }), 'off')
    assert.equal(autoplayState({ ...base, stacked: true }), 'off')
    assert.equal(autoplayState({ ...base, count: 1 }), 'off')
  })
})

describe('Tabs with autoplay, blocks in tabs and the list layout (server HTML)', () => {
  it('autoplay: a progress line in each tab and a pause button after the panels', () => {
    const html = renderToStaticMarkup(tabs({ autoplay: true, seconds: 4 })())
    assert.equal(html.match(/<span aria-hidden="true" data-tabs-progress=""/g)?.length, 3)
    assert.match(html, /<button data-builder-control="" type="button" data-tabs-pause="">Pause<\/button><\/div><\/div>/)
    // The server cannot know if the block is on screen: the open tab's line waits at its start.
    assert.match(html, /animation-name:builder-tabs-progress;animation-duration:4s;[^"]*animation-play-state:paused"/)
    assert.equal(html.match(/animation-name/g)?.length, 1)
    assert.match(html, /@keyframes builder-tabs-progress/)
  })

  it('without autoplay or the list layout: no line, no button, no CSS (as before)', () => {
    const html = renderToStaticMarkup(tabs()())
    assert.doesNotMatch(html, /data-tabs-progress|data-tabs-pause|<style|data-tabs-stack/)
  })

  it('list layout: closed panels are marked for the CSS (not hidden), and tabs and panels get their order', () => {
    const html = renderToStaticMarkup(tabs({ stackBelow: 'lg' })())
    assert.match(html, /data-tabs="" data-tabs-stack="lg"/)
    assert.doesNotMatch(html, / hidden=""/)
    assert.equal(html.match(/data-tab-hidden=""/g)?.length, 2)
    assert.match(html, /role="tab"[^>]*style="order:2"[^>]*>Tab 2</)
    assert.match(html, /data-tab-panel="two" class="pt-6 builder-css" style="order:3"/)
    assert.match(html, /@media \(width < 64rem\)/)
  })

  it('a tab with blocks in its "item" slot shows them in its button; on the canvas that tab is no control', () => {
    const block: Block = {
      id: 'rich',
      type: 'tabs',
      slots: {
        tabs: [
          { id: 'a', type: 'tab', props: { label: 'Strategy' }, slots: { item: [{ id: 'a_h', type: 'heading', props: { text: 'Strategy', level: 'h3' } }] } },
          tab('b', 'Design', 'Pictures.'),
        ],
      },
    }
    const render = (mode: 'site' | 'canvas') =>
      renderToStaticMarkup(createElement(RenderLayout, { layout: { version: 1, blocks: [block] }, blocks, components: eagerComponents, mode }))
    const site = render('site')
    assert.match(site, /<button type="button" role="tab"[^>]*data-tab-for="a"[^>]*><h\d[^>]*>Strategy<\/h\d><\/button>/)
    const canvas = render('canvas')
    const buttonA = /<button [^>]*data-tab-for="a"[^>]*>/.exec(canvas)![0]
    assert.doesNotMatch(buttonA, /data-builder-control/)
    assert.match(buttonA, /data-slot-owner="a" data-slot="item"/)
    assert.match(/<button [^>]*data-tab-for="b"[^>]*>/.exec(canvas)![0], /data-builder-control=""/)
    // Each block id is on the page once: the tab block's own id stays on its panel.
    assert.equal(canvas.match(/data-block-id="a_h"/g)?.length, 1)
    assert.equal(canvas.match(/data-block-id="a"/g)?.length, 1)
  })
})

type Report = (entries: { isIntersecting: boolean }[]) => void

/** The window says how wide it is and whether the visitor asks for less motion; `onScreen` reports the block. */
function stubWindow(dom: Dom, { wide = true, reduced = false } = {}) {
  const reports: Report[] = []
  Object.assign(dom.window, {
    matchMedia: (query: string) => ({
      matches: query.includes('reduced-motion') ? reduced : wide,
      addEventListener() {},
      removeEventListener() {},
    }),
    IntersectionObserver: class {
      constructor(report: Report) {
        reports.push(report)
      }
      observe() {}
      disconnect() {}
    },
  })
  return { onScreen: (on: boolean) => reports.forEach((report) => report([{ isIntersecting: on }])) }
}

/** A mouse pointer event. React makes its enter and leave events from "over" and "out". */
const pointer = (dom: Dom, type: 'pointerover' | 'pointerout', relatedTarget: Element | null = null) =>
  new (dom.window as unknown as typeof globalThis).PointerEvent(type, { bubbles: true, pointerType: 'mouse', relatedTarget })

describe('Tabs autoplay in the browser', () => {
  it('moves on while on screen, holds under the pointer, and stops when the visitor picks a tab', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const dom = await mountDom(t)
    const screen = stubWindow(dom)
    await dom.render(tabs({ autoplay: true, seconds: 2 })())
    // Off screen: it waits.
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [true, false, false])
    await dom.run(() => screen.onScreen(true))
    await dom.run(() => t.mock.timers.tick(2000))
    assert.deepEqual(selected(dom.container), [false, true, false])
    assert.deepEqual(shown(dom.container), [false, true, false])
    const line = () => dom.container.querySelectorAll<HTMLElement>('[data-tabs-progress]')[1]!
    assert.equal(line().style.animationName, 'builder-tabs-progress')
    assert.equal(line().style.animationDuration, '2s')
    // A mouse over the block holds it; the line pauses with it.
    const root = dom.container.querySelector('[data-tabs-panels]')!
    await dom.run(() => root.dispatchEvent(pointer(dom, 'pointerover')))
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [false, true, false])
    assert.equal(line().style.animationPlayState, 'paused')
    await dom.run(() => root.dispatchEvent(pointer(dom, 'pointerout', dom.window.document.body)))
    await dom.run(() => t.mock.timers.tick(2000))
    assert.deepEqual(selected(dom.container), [false, false, true])
    // A pick stops it for good; the button offers Play, and no line runs.
    await dom.run(() => dom.container.querySelector<HTMLButtonElement>('[role="tab"]')!.click())
    await dom.run(() => t.mock.timers.tick(10000))
    assert.deepEqual(selected(dom.container), [true, false, false])
    assert.equal(pauseButton(dom.container).textContent, 'Play')
    assert.equal(dom.container.querySelector<HTMLElement>('[data-tabs-progress]')!.style.animationName, '')
  })

  it('the pause button stops and starts it; focus inside holds it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const dom = await mountDom(t)
    const screen = stubWindow(dom)
    await dom.render(tabs({ autoplay: true, seconds: 2 })())
    await dom.run(() => screen.onScreen(true))
    await dom.run(() => pauseButton(dom.container).click())
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [true, false, false])
    await dom.run(() => pauseButton(dom.container).click())
    assert.equal(pauseButton(dom.container).textContent, 'Pause')
    await dom.run(() => t.mock.timers.tick(2000))
    assert.deepEqual(selected(dom.container), [false, true, false])
    // The focus in a panel holds it.
    await dom.run(() => dom.container.querySelectorAll<HTMLElement>('[role="tabpanel"]')[1]!.focus())
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [false, true, false])
  })

  it('with reduced motion it starts paused, and Play starts it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const dom = await mountDom(t)
    const screen = stubWindow(dom, { reduced: true })
    await dom.render(tabs({ autoplay: true, seconds: 2 })())
    await dom.run(() => screen.onScreen(true))
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [true, false, false])
    assert.equal(pauseButton(dom.container).textContent, 'Play')
    await dom.run(() => pauseButton(dom.container).click())
    await dom.run(() => t.mock.timers.tick(2000))
    assert.deepEqual(selected(dom.container), [false, true, false])
  })

  it('pointing at a tab opens it and autoplay goes on', async (t) => {
    const dom = await mountDom(t)
    stubWindow(dom)
    await dom.render(tabs({ autoplay: true })())
    const third = dom.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2]!
    await dom.run(() => third.dispatchEvent(pointer(dom, 'pointerover')))
    assert.deepEqual(selected(dom.container), [false, false, true])
    assert.equal(pauseButton(dom.container).textContent, 'Pause')
  })

  it('in the editor it never moves', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const dom = await mountDom(t)
    const screen = stubWindow(dom)
    await dom.render(tabs({ autoplay: true, seconds: 1 })('canvas'))
    await dom.run(() => screen.onScreen(true))
    await dom.run(() => t.mock.timers.tick(5000))
    assert.deepEqual(selected(dom.container), [true, false, false])
  })
})

describe('Tabs as a list in the browser', () => {
  it('below the width: no tab roles, every panel open, no autoplay controls', async (t) => {
    const dom = await mountDom(t)
    stubWindow(dom, { wide: false })
    await dom.render(tabs({ stackBelow: 'lg', autoplay: true })())
    assert.equal(dom.container.querySelectorAll('[role="tab"], [role="tablist"], [role="tabpanel"]').length, 0)
    const panels = [...dom.container.querySelectorAll('[data-tab-panel]')]
    assert.equal(panels.length, 3)
    assert.ok(panels.every((p) => !p.hasAttribute('hidden') && !p.hasAttribute('data-tab-hidden')))
    assert.equal(dom.container.querySelector('[data-tabs-pause], [data-tabs-progress]'), null)
    // Each tab comes right before its panel.
    const order = [...dom.container.querySelectorAll<HTMLElement>('[data-tab-for], [data-tab-panel]')].map((el) => el.style.order)
    assert.deepEqual(order, ['0', '2', '4', '1', '3', '5'])
  })

  it('from the width up: tabs, and closed panels hidden', async (t) => {
    const dom = await mountDom(t)
    stubWindow(dom, { wide: true })
    await dom.render(tabs({ stackBelow: 'lg' })())
    assert.deepEqual(selected(dom.container), [true, false, false])
    assert.deepEqual(shown(dom.container), [true, false, false])
  })
})
