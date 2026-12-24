import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'

import { mountDom } from './dom.test-data'
import { markSeen, pageAllowed, popupRule, seenRecently, watchPopup, type PopupRule } from './popupOpen'

const rule = (over: Partial<PopupRule> = {}): PopupRule => ({ when: 'delay', seconds: 5, percent: 50, repeat: 'days', days: 7, pages: '', ...over })

async function dom(t: TestContext, url?: string) {
  const mounted = await mountDom(t, url)
  const { window } = mounted
  const extra = { localStorage: window.localStorage, sessionStorage: window.sessionStorage, location: window.location, matchMedia: () => ({ matches: false }), innerHeight: 800, scrollY: 0 }
  for (const [key, value] of Object.entries(extra)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  return window
}

describe('popupRule', () => {
  it('reads the props with their defaults, and is null for a popup that opens on a click', () => {
    assert.equal(popupRule({}), null)
    assert.equal(popupRule({ openWhen: 'never' }), null)
    assert.deepEqual(popupRule({ openWhen: 'delay' }), rule({ seconds: 10 }))
    assert.equal(popupRule({ openWhen: 'scroll', openPercent: 900 })?.percent, 100)
  })
})

describe('pageAllowed', () => {
  it('matches paths, wildcards and exceptions', () => {
    assert.equal(pageAllowed('', '/anything'), true)
    assert.equal(pageAllowed('/pricing', '/pricing/'), true)
    assert.equal(pageAllowed('/pricing', '/pricing-old'), false)
    assert.equal(pageAllowed('/blog/*\n!/blog/news', '/blog/hello'), true)
    assert.equal(pageAllowed('/blog/*\n!/blog/news', '/blog'), true)
    assert.equal(pageAllowed('/blog/*\n!/blog/news', '/blog/news'), false)
    assert.equal(pageAllowed('!/contact', '/about'), true)
    assert.equal(pageAllowed('https://example.com/a.b?x=1', '/a.b'), true)
    assert.equal(pageAllowed('/a.b', '/aXb'), false)
    assert.equal(pageAllowed('/', '/'), true)
  })
})

describe('how often', () => {
  it('waits the days, once per visit, or never again', async (t) => {
    const window = await dom(t)
    assert.equal(seenRecently('p', rule()), false)
    markSeen('p')
    assert.equal(seenRecently('p', rule({ repeat: 'always' })), false)
    assert.equal(seenRecently('p', rule({ repeat: 'visit' })), true)
    window.sessionStorage.clear()
    assert.equal(seenRecently('p', rule({ repeat: 'visit' })), false)
    assert.equal(seenRecently('p', rule()), true)
    assert.equal(seenRecently('p', rule(), Date.now() + 8 * 86_400_000), false)
    assert.equal(seenRecently('p', rule({ repeat: 'never' }), Date.now() + 800 * 86_400_000), true)
    markSeen('p', true)
    markSeen('p')
    assert.equal(seenRecently('p', rule({ repeat: 'always' })), true, 'a sent form ends it for good')
  })
})

describe('watchPopup', () => {
  it('opens after the delay, waits while someone types, and not on other pages', async (t) => {
    const window = await dom(t, 'http://localhost:3000/pricing')
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    let opened = 0
    const input = window.document.createElement('input')
    window.document.body.append(input)
    input.focus()
    const stop = watchPopup('a', rule(), () => opened++)
    t.mock.timers.tick(5000)
    assert.equal(opened, 0)
    input.blur()
    t.mock.timers.tick(2000)
    assert.equal(opened, 1)
    stop()
    watchPopup('b', rule({ pages: '/blog/*' }), () => opened++)()
    const off = watchPopup('c', rule({ pages: '/blog/*' }), () => opened++)
    t.mock.timers.tick(20_000)
    assert.equal(opened, 1)
    off()
  })

  it('opens when the pointer leaves at the top, not in the first seconds and not at the sides', async (t) => {
    const window = await dom(t)
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    let opened = 0
    const stop = watchPopup('a', rule({ when: 'leave' }), () => opened++)
    const leave = (clientY: number) => window.document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY }))
    leave(-1)
    t.mock.timers.tick(5000)
    leave(300)
    assert.equal(opened, 0)
    leave(-1)
    leave(-1)
    assert.equal(opened, 1)
    stop()
  })
})
