import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import vm from 'node:vm'

import { AB_BOTS, AB_FILL_SCRIPT, AB_GOALS_SCRIPT, AB_PICK_SCRIPT, AB_TEST_SCRIPT_HASHES } from './scripts'
import { pickByWeight, splitOf, splitWith, wholePercents, goalPath, type AbTestLive } from './shared'
import { chooseVersion, countGoal, countView, setAbTestConsent, trackGoal } from './visitor'

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

type Visitor = { search?: string; pathname?: string; userAgent?: string; webdriver?: boolean; doNotTrack?: string; storage?: Record<string, string>; blocked?: boolean; random?: number }

const refuse = () => {
  throw new Error('Storage is blocked')
}

/** A browser as far as the scripts need it. `beacons` holds what was sent. */
function browser(visitor: Visitor = {}) {
  const values: Record<string, string> = { ...visitor.storage }
  const methods = {
    getItem: (key: string) => (visitor.blocked ? refuse() : (values[key] ?? null)),
    setItem: (key: string, value: string) => (visitor.blocked ? refuse() : void (values[key] = String(value))),
    removeItem: (key: string) => void delete values[key],
  }
  const localStorage = new Proxy(methods, {
    get: (target, key) => (key in target ? target[key as keyof typeof target] : visitor.blocked ? refuse() : values[String(key)]),
    set: (_target, key, value) => (visitor.blocked ? refuse() : ((values[String(key)] = String(value)), true)),
  })
  const beacons: Array<{ url: string; body: Record<string, unknown> }> = []
  const listeners: Record<string, Array<(event: unknown) => void>> = {}
  const math = Object.create(Math) as Math
  if (visitor.random !== undefined) math.random = () => visitor.random!
  const window: Record<string, unknown> = {
    localStorage,
    location: { search: visitor.search ?? '', pathname: visitor.pathname ?? '/' },
    navigator: {
      userAgent: visitor.userAgent ?? CHROME,
      webdriver: visitor.webdriver ?? false,
      doNotTrack: visitor.doNotTrack ?? null,
      sendBeacon: (url: string, body: string) => (beacons.push({ url, body: JSON.parse(body) as Record<string, unknown> }), true),
    },
    history: { pushState: () => {}, replaceState: () => {} },
    addEventListener: (name: string, listener: (event: unknown) => void) => (listeners[name] ??= []).push(listener),
    setTimeout: (run: () => void) => run(),
    Math: math,
    JSON,
  }
  window.window = window
  return { window, values, beacons, listeners, stored: () => JSON.parse(values.pcab ?? '{}') as Record<string, Record<string, unknown>> }
}

const TEST = { key: 'b_test', versions: ['b_one', 'b_two', 'b_three'], split: [50, 30, 20], flags: '' }

/** Runs the inline script in version A's box. */
function runPick(page: ReturnType<typeof browser>, test = TEST) {
  const attributes: Record<string, unknown> = {}
  const root = {
    dataset: { ab: test.key, abv: test.versions.join(' '), abs: test.split.join(' '), ...(test.flags ? { abf: test.flags } : {}) },
    setAttribute: (name: string, value: unknown) => (attributes[name] = value),
  }
  const written: string[] = []
  const document = { currentScript: { parentNode: { parentNode: root } }, write: (html: string) => written.push(html) }
  vm.runInNewContext(AB_PICK_SCRIPT, { ...page.window, window: page.window, document })
  const choice = (page.window.__pcab as Record<string, { v: string; n?: 1; p?: 1 }>)[test.key]!
  return { choice, on: attributes['data-ab-on'], written }
}

const saved = new Map(['window', 'localStorage', 'navigator', 'fetch'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
function use(page: ReturnType<typeof browser>) {
  for (const [name, value] of Object.entries({ window: page.window, localStorage: page.window.localStorage, navigator: page.window.navigator })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
}
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
})

describe('the inline scripts', () => {
  it('have the documented hashes for a Content Security Policy', () => {
    const hashes = [AB_PICK_SCRIPT, AB_FILL_SCRIPT].map((text) => `sha256-${createHash('sha256').update(text).digest('base64')}`)
    assert.deepEqual(AB_TEST_SCRIPT_HASHES, hashes)
  })
  it('hold nothing that ends a script element', () => {
    for (const text of [AB_PICK_SCRIPT, AB_FILL_SCRIPT, AB_GOALS_SCRIPT]) assert.ok(!/<\/script|<!--/i.test(text))
  })
})

describe('choosing a version', () => {
  it('follows the split', () => {
    const counts = [0, 0, 0]
    for (let i = 0; i < 1000; i++) counts[TEST.versions.indexOf(runPick(browser({ random: i / 1000 })).choice.v)]! += 1
    assert.deepEqual(counts, [500, 300, 200])
  })
  it('never picks a version with 0 percent', () => {
    for (const split of [[0, 100, 0], [100, 0, 0], [0, 0, 100]]) {
      const expected = TEST.versions[split.indexOf(100)]
      for (const random of [0, 0.5, 0.999999]) assert.equal(runPick(browser({ random }), { ...TEST, split }).choice.v, expected)
    }
  })
  it('hides version A and opens the noscript only for another version', () => {
    const a = runPick(browser({ random: 0 }))
    assert.deepEqual([a.on, a.written], [undefined, []])
    const b = runPick(browser({ random: 0.6 }))
    assert.deepEqual([b.on, b.written], [1, ['<noscript>']])
  })
  it('keeps the version when the split changes', () => {
    const first = browser({ random: 0.9 })
    assert.equal(runPick(first).choice.v, 'b_three')
    const later = runPick(browser({ random: 0, storage: first.values }), { ...TEST, split: [99, 1, 0] })
    assert.equal(later.choice.v, 'b_three')
    assert.equal(later.choice.n, 1)
  })
  it('picks again when the version is gone, and keeps the other tests', () => {
    const page = browser({ random: 0, storage: { pcab: '{"b_test":{"v":"b_old","s":5,"c":1},"b_other":{"v":"x"}}' } })
    assert.equal(runPick(page).choice.v, 'b_one')
    assert.deepEqual(page.stored(), { b_test: { v: 'b_one' }, b_other: { v: 'x' } })
  })

  const cases: Array<[string, Visitor, string, { v: string; n?: 1; p?: 1 }]> = [
    ['a visitor', { random: 0.6 }, '', { v: 'b_two', n: 1 }],
    ['a preview link', { search: '?x=1&ab=b_test:c', random: 0 }, '', { v: 'b_three', p: 1 }],
    ['an encoded preview link', { search: '?ab=b_test%3AB' }, '', { v: 'b_two', p: 1 }],
    ['a preview link of another test', { search: '?ab=b_nope:b', random: 0 }, '', { v: 'b_one', n: 1 }],
    ['a preview link to a version that is not there', { search: '?ab=b_test:d', random: 0 }, '', { v: 'b_one', n: 1 }],
    ['a draft preview', { random: 0.9 }, 'p', { v: 'b_one' }],
    ['a draft preview with a link', { search: '?ab=b_test:b' }, 'p', { v: 'b_two', p: 1 }],
    ['Googlebot', { random: 0.9, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, '', { v: 'b_one' }],
    ['an automated browser', { random: 0.9, webdriver: true }, '', { v: 'b_one' }],
    ['Do Not Track, not respected', { random: 0.9, doNotTrack: '1' }, '', { v: 'b_three', n: 1 }],
    ['Do Not Track, respected', { random: 0.9, doNotTrack: '1' }, 'd', { v: 'b_one' }],
    ['no consent yet', { random: 0.9 }, 'c', { v: 'b_one' }],
    ['with consent', { random: 0.9, storage: { 'pcab-ok': '1' } }, 'c', { v: 'b_three', n: 1 }],
    ['blocked storage', { random: 0.9, blocked: true }, '', { v: 'b_one' }],
    ['broken storage', { random: 0.9, storage: { pcab: 'null' } }, '', { v: 'b_one' }],
  ]
  for (const [name, visitor, flags, expected] of cases) {
    it(`${name}: the script and the app agree`, () => {
      const test = { ...TEST, flags }
      const scripted = browser(visitor)
      assert.deepEqual({ ...runPick(scripted, test).choice }, expected)
      const app = browser(visitor)
      use(app)
      assert.deepEqual(chooseVersion(test, () => visitor.random ?? 0), expected)
      assert.deepEqual(app.values, scripted.values, 'and store the same')
    })
  }
  it('knows bots from phones', () => {
    assert.ok(AB_BOTS.test('Mozilla/5.0 AppleWebKit/537.36 (compatible; bingbot/2.0)'))
    assert.ok(AB_BOTS.test('AhrefsBot/7.0'))
    assert.ok(!AB_BOTS.test('Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) Chrome/120 Mobile Safari/537.36'))
    assert.ok(!AB_BOTS.test(CHROME))
  })
})

describe('counting in the browser', () => {
  const live: AbTestLive = { ...TEST, name: 'Hero', endpoint: '/api/builder/ab', goal: '', kind: 'click' }
  it('counts one view and one goal per browser, and no goal without a view', () => {
    const page = browser({ random: 0 })
    use(page)
    const { v } = chooseVersion(live, () => 0)
    countGoal(live, v)
    assert.equal(page.beacons.length, 0, 'not seen yet')
    for (let i = 0; i < 3; i++) countView(live, v, 600_000)
    for (let i = 0; i < 3; i++) countGoal(live, v)
    assert.deepEqual(page.beacons.map(({ body }) => body), [
      { t: 'b_test', v: 'b_one', e: 'view' },
      { t: 'b_test', v: 'b_one', e: 'goal', s: 10 },
    ])
  })
  it('sends nothing when the browser cannot remember it', () => {
    const page = browser({ blocked: true })
    use(page)
    countView(live, 'b_one')
    countGoal(live, 'b_one')
    assert.equal(page.beacons.length, 0)
  })
  it('forgets everything when consent is taken back', () => {
    const page = browser({ storage: { pcab: '{}' } })
    use(page)
    setAbTestConsent(true)
    assert.equal(page.values['pcab-ok'], '1')
    setAbTestConsent(false)
    assert.deepEqual(page.values, {})
  })
})

const run = (page: ReturnType<typeof browser>) =>
  vm.runInNewContext(AB_GOALS_SCRIPT, { ...page.window, window: page.window, document: { currentScript: { src: 'https://site.test/api/builder/ab/goals.js?v=1' } } })
const seen = (goal: string) => ({ pcab: JSON.stringify({ b_test: { v: 'b_two', s: 7, g: goal }, b_unseen: { v: 'x', g: goal } }) })

describe('the goals file', () => {
  it('counts a visit after a full page load, once', () => {
    const page = browser({ pathname: '/thanks/', storage: seen('p:/thanks') })
    run(page)
    assert.deepEqual(page.beacons, [{ url: 'https://site.test/api/builder/ab', body: { t: 'b_test', v: 'b_two', e: 'goal', s: 7 } }])
    const again = browser({ pathname: '/thanks', storage: page.values })
    run(again)
    assert.equal(again.beacons.length, 0)
  })
  it('counts a visit after a navigation inside the app', () => {
    const page = browser({ pathname: '/', storage: seen('p:/thanks') })
    run(page)
    assert.equal(page.beacons.length, 0)
    ;(page.window.location as { pathname: string }).pathname = '/thanks'
    ;(page.window.history as { pushState: () => void }).pushState()
    assert.equal(page.beacons.length, 1)
  })
  it('counts custom goals sent before and after it loads', () => {
    const page = browser({ storage: seen('e:signup') })
    use(page)
    trackGoal('other')
    trackGoal('signup')
    run(page)
    assert.equal(page.beacons.length, 1)
    trackGoal('signup')
    assert.equal(page.beacons.length, 1)
    const late = browser({ storage: seen('e:signup') })
    use(late)
    run(late)
    trackGoal('signup')
    assert.equal(late.beacons.length, 1)
  })
})

const versions = (...shares: Array<number | undefined>) => shares.map((share) => ({ props: share === undefined ? {} : { share } }))

describe('the split', () => {
  it('is equal without shares, and always adds up to 100', () => {
    assert.deepEqual(splitOf(versions(undefined, undefined)), [50, 50])
    assert.deepEqual(splitOf(versions(undefined, undefined, undefined)), [34, 33, 33])
    assert.deepEqual(splitOf(versions(80, undefined, undefined)), [80, 10, 10])
    assert.deepEqual(splitOf(versions(90, 90)), [50, 50])
    assert.deepEqual(splitOf(versions(0, 0)), [50, 50])
    assert.deepEqual(wholePercents([1, 1, 1, 1]), [25, 25, 25, 25])
  })
  it('moves the others in proportion', () => {
    assert.deepEqual(splitWith([50, 50], 0, 70), [70, 30])
    assert.deepEqual(splitWith([50, 30, 20], 0, 0), [0, 60, 40])
    assert.deepEqual(splitWith([100, 0, 0], 0, 50), [50, 25, 25])
    assert.deepEqual(splitWith([34, 33, 33], 1, 35).reduce((a, b) => a + b), 100)
  })
  it('picks by weight', () => {
    assert.equal(pickByWeight([0, 0], 0.5), 0)
    assert.equal(pickByWeight([50, 50], 0.4999), 0)
    assert.equal(pickByWeight([50, 50], 0.5), 1)
  })
})

describe('goalPath', () => {
  it('compares addresses without what does not matter', () => {
    assert.equal(goalPath('/thanks/?a=1#x'), '/thanks')
    assert.equal(goalPath('https://site.test/thanks'), '/thanks')
    assert.equal(goalPath('/'), '/')
    for (const none of ['', null, 'mailto:a@b.c', '#top', 'javascript:alert(1)']) assert.equal(goalPath(none), null)
  })
})
