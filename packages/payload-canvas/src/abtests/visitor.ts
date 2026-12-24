// A visitor's part in the A/B tests of a page, in the browser: which version, seen, goal reached.
// Everything is in this browser's local storage. Nothing identifies the visitor, here or on the server.

import { AB_CONSENT_KEY, AB_GOALS_GLOBAL, AB_STORAGE_KEY, pickByWeight, type AbTestLive } from './shared'
import { AB_BOTS } from './scripts'

/** One test in local storage. `s`: the minute it was seen. `c`: the goal counted. `g`: the goal other pages look for. */
export type StoredTest = { v: string; s?: number; c?: 1; g?: string }

/** The version this page shows. `n`: it counts. `p`: a preview link picked it. */
export type AbChoice = { v: string; n?: 1; p?: 1 }

type AbWindow = Window & { __pcab?: Record<string, AbChoice>; dataLayer?: unknown[] } & Partial<Record<typeof AB_GOALS_GLOBAL, { push: (name: string) => unknown }>>

function readTests(): Record<string, StoredTest> {
  const value: unknown = JSON.parse(localStorage.getItem(AB_STORAGE_KEY) || '{}')
  if (!value || typeof value !== 'object') throw new Error('Not readable')
  return value as Record<string, StoredTest>
}

/** The version the inline script chose, or undefined when it did not run. */
export const chosenByScript = (test: Pick<AbTestLive, 'key'>): AbChoice | undefined => (window as AbWindow).__pcab?.[test.key]

/**
 * The version for a visitor who came by a link inside the app, where no inline script runs. The
 * same rules as `AB_PICK_SCRIPT` (`scripts.test.ts` compares them).
 */
export function chooseVersion(test: Pick<AbTestLive, 'key' | 'versions' | 'split' | 'flags'>, random: () => number = Math.random): AbChoice {
  const chosen = ((window as AbWindow).__pcab ??= {})
  const known = chosen[test.key]
  if (known && test.versions.includes(known.v)) return known
  let choice: AbChoice = { v: test.versions[0]! }
  try {
    const link = /[?&]ab=([\w-]+)(?::|%3A)([a-d])/i.exec(window.location.search)
    const linked = link?.[1] === test.key ? test.versions['abcd'.indexOf(link[2]!.toLowerCase())] : undefined
    if (linked) choice = { v: linked, p: 1 }
    else if (takesPart(test.flags)) {
      const tests = readTests()
      let stored = tests[test.key]
      if (!stored || !test.versions.includes(stored.v)) {
        stored = { v: test.versions[pickByWeight(test.split, random())]! }
        localStorage.setItem(AB_STORAGE_KEY, JSON.stringify({ ...tests, [test.key]: stored }))
      }
      choice = { v: stored.v, n: 1 }
    }
  } catch {
    // Storage blocked: version A, not counted. A visitor must not see another version on each page.
  }
  chosen[test.key] = choice
  return choice
}

function takesPart(flags: string): boolean {
  const { userAgent, webdriver, doNotTrack } = navigator
  if (flags.includes('p') || webdriver || AB_BOTS.test(userAgent)) return false
  if (flags.includes('d') && (doNotTrack === '1' || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl)) return false
  return !flags.includes('c') || localStorage.getItem(AB_CONSENT_KEY) === '1'
}

function send(endpoint: string, body: Record<string, unknown>): void {
  const text = JSON.stringify(body)
  if (navigator.sendBeacon?.(endpoint, text)) return
  void fetch(endpoint, { method: 'POST', body: text, keepalive: true }).catch(() => {})
}

/** Changes the stored test when it still has this version. False when it cannot be stored: then nothing counts. */
function update(test: AbTestLive, version: string, change: (stored: StoredTest) => boolean): boolean {
  try {
    const tests = readTests()
    const stored = tests[test.key]
    if (stored?.v !== version || !change(stored)) return false
    localStorage.setItem(AB_STORAGE_KEY, JSON.stringify(tests))
    return true
  } catch {
    return false
  }
}

/** Keeps the goal in step with the published test: other pages look for it. */
export function rememberGoal(test: AbTestLive, version: string): void {
  update(test, version, (stored) => {
    if (!stored.s || (stored.g ?? '') === test.goal) return false
    if (test.goal) stored.g = test.goal
    else delete stored.g
    return true
  })
}

/** The visitor saw the test. Counts once per browser. */
export function countView(test: AbTestLive, version: string, now = Date.now()): void {
  const seen = Math.floor(now / 60_000)
  const first = update(test, version, (stored) => {
    if (stored.s) return false
    stored.s = seen
    if (test.goal) stored.g = test.goal
    return true
  })
  if (first) send(test.endpoint, { t: test.key, v: version, e: 'view' })
}

/** The visitor reached the goal. Counts once per browser, and only after a counted view. */
export function countGoal(test: AbTestLive, version: string): void {
  let seen = 0
  const first = update(test, version, (stored) => {
    if (!stored.s || stored.c) return false
    seen = stored.s
    stored.c = 1
    return true
  })
  if (first) send(test.endpoint, { t: test.key, v: version, e: 'goal', s: seen })
}

/** Puts an entry on `window.dataLayer` (Google Tag Manager, gtag). Only with the option `analytics`. */
export function pushToDataLayer(entry: Record<string, unknown>): void {
  const target = window as AbWindow
  ;(target.dataLayer ??= []).push(entry)
}

/**
 * Counts a custom goal: tests with the goal "Custom event" and this name count a conversion for
 * the visitor's version. Safe to call on any page, before or after the page's scripts load, and
 * without a running test.
 */
export function trackGoal(name: string): void {
  if (typeof window === 'undefined') return
  const target = window as AbWindow
  ;(target[AB_GOALS_GLOBAL] ??= [] as string[]).push(name)
}

/**
 * For `websiteBuilder({ abTests: { consent: true } })`: tells the A/B tests whether the visitor
 * agreed. Until `true`, visitors see version A, and nothing is stored or counted. `false` also
 * forgets the versions this browser got. It takes effect on the next page.
 */
export function setAbTestConsent(allowed: boolean): void {
  try {
    if (allowed) {
      localStorage.setItem(AB_CONSENT_KEY, '1')
      return
    }
    localStorage.removeItem(AB_CONSENT_KEY)
    localStorage.removeItem(AB_STORAGE_KEY)
  } catch {
    // Storage blocked: nothing is stored or counted anyway.
  }
}
