// Popups that open by themselves: when (after a delay, on scroll, when the visitor is about to
// leave), on which pages, and how often. Loaded only by popups that use it (`import()` in
// Popup.tsx), so a popup with a button costs nothing extra.

export type PopupRule = {
  when: 'delay' | 'scroll' | 'leave'
  /** `delay`: seconds on the page. */
  seconds: number
  /** `scroll`: how far down the page, in percent. */
  percent: number
  /** Again after it was closed: on every page view, once per visit (browser tab), after some days, or never. */
  repeat: 'always' | 'visit' | 'days' | 'never'
  days: number
  /** Path patterns, one per line ("/blog/*"). Empty: every page. A line that starts with "!" leaves pages out. */
  pages: string
}

const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/** The rule a popup's props describe, or null for a popup that opens from its button only. */
export function popupRule(props: Record<string, unknown>): PopupRule | null {
  const { openWhen, openRepeat, openPages } = props
  if (openWhen !== 'delay' && openWhen !== 'scroll' && openWhen !== 'leave') return null
  return {
    when: openWhen,
    seconds: number(props.openSeconds, 10, 0, 3600),
    percent: number(props.openPercent, 50, 1, 100),
    repeat: openRepeat === 'always' || openRepeat === 'visit' || openRepeat === 'never' ? openRepeat : 'days',
    days: number(props.openDays, 7, 1, 365),
    pages: typeof openPages === 'string' ? openPages : '',
  }
}

const cleanPath = (path: string) => `/${path.trim().replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '')}`

/** True when `path` matches the pattern. `*` stands for any text; "/blog/*" also matches "/blog". */
function matches(pattern: string, path: string): boolean {
  const clean = cleanPath(pattern)
  const source = clean.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
  return new RegExp(`^${source}$`, 'i').test(path) || (clean.endsWith('/*') && cleanPath(clean.slice(0, -2)).toLowerCase() === path.toLowerCase())
}

/** True when the popup may open on this page (see `PopupRule.pages`). */
export function pageAllowed(pages: string, pathname: string): boolean {
  const path = cleanPath(pathname)
  const lines = pages.split(/[\n,]/).map((line) => line.trim()).filter(Boolean)
  if (lines.some((line) => line.startsWith('!') && matches(line.slice(1), path))) return false
  const wanted = lines.filter((line) => !line.startsWith('!'))
  return wanted.length === 0 || wanted.some((line) => matches(line, path))
}

const KEY = 'pc-popup:'
const DAY_MS = 86_400_000

/** A browser store that never throws (blocked storage, private windows). */
const read = (store: () => Storage, key: string): string | null => {
  try {
    return store().getItem(key)
  } catch {
    return null
  }
}
const write = (store: () => Storage, key: string, value: string) => {
  try {
    store().setItem(key, value)
  } catch {
    // Without storage the popup may open again.
  }
}

/** True when the visitor closed this popup (or sent its form) too recently to see it again. */
export function seenRecently(id: string, rule: Pick<PopupRule, 'repeat' | 'days'>, now = Date.now()): boolean {
  const last = read(() => localStorage, KEY + id)
  // The form in the popup was sent: it did its job.
  if (last === 'done') return true
  if (rule.repeat === 'always') return false
  if (read(() => sessionStorage, KEY + id)) return true
  if (rule.repeat === 'visit' || last === null) return false
  return rule.repeat === 'never' || now - Number(last) < rule.days * DAY_MS
}

export function markSeen(id: string, done = false) {
  write(() => sessionStorage, KEY + id, '1')
  if (done || read(() => localStorage, KEY + id) !== 'done') write(() => localStorage, KEY + id, done ? 'done' : String(Date.now()))
}

/** Not now: another box is open, or the visitor types in a field. */
function busy(): boolean {
  if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], :popover-open')) return true
  const active = document.activeElement
  return active instanceof HTMLElement && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))
}

/** Phones have no pointer that leaves the page: a quick scroll back up means the same there. */
const LEAVE_SCROLL_PX = 300
const LEAVE_SCROLL_MS = 600
/** Someone who leaves in the first seconds never read the page. */
const LEAVE_AFTER_MS = 4000
const RETRY_MS = 2000

/** Calls `open` once when the rule's moment comes. Returns a function that stops waiting. */
export function watchPopup(id: string, rule: PopupRule, open: () => void): () => void {
  let stop: (() => void) | null = null
  let page = ''

  const start = () => {
    stop?.()
    stop = null
    page = location.pathname
    if (!pageAllowed(rule.pages, page) || seenRecently(id, rule)) return
    const cleanups: (() => void)[] = []
    const end = () => {
      for (const cleanup of cleanups) cleanup()
      stop = null
    }
    const fire = () => {
      if (busy()) {
        // A moment that passed (time, scroll) waits; someone about to leave gets the next one.
        if (rule.when === 'leave') return
        const retry = setTimeout(fire, RETRY_MS)
        cleanups.push(() => clearTimeout(retry))
        return
      }
      end()
      open()
    }
    const listen = (target: EventTarget, type: string, handler: (event: Event) => void) => {
      target.addEventListener(type, handler, { passive: true })
      cleanups.push(() => target.removeEventListener(type, handler))
    }
    if (rule.when === 'delay') {
      const timer = setTimeout(fire, rule.seconds * 1000)
      cleanups.push(() => clearTimeout(timer))
    } else if (rule.when === 'scroll') {
      let fired = false
      const check = () => {
        const root = document.documentElement
        const room = root.scrollHeight - innerHeight
        if (fired || room <= 0 || (scrollY / room) * 100 < rule.percent) return
        fired = true
        fire()
      }
      listen(window, 'scroll', check)
      check()
    } else {
      const from = Date.now()
      const early = () => Date.now() - from < LEAVE_AFTER_MS
      listen(document.documentElement, 'mouseleave', (event) => {
        if ((event as MouseEvent).clientY <= 0 && !early()) fire()
      })
      if (matchMedia('(pointer: coarse)').matches) {
        let top = scrollY
        let at = Date.now()
        listen(window, 'scroll', () => {
          const now = Date.now()
          if (scrollY > top || now - at > LEAVE_SCROLL_MS) {
            top = scrollY
            at = now
          } else if (top - scrollY > LEAVE_SCROLL_PX && !early()) fire()
        })
      }
    }
    stop = end
  }

  // A popup in the site's header or footer stays while the visitor goes from page to page.
  const onNavigate = () => {
    if (location.pathname !== page) start()
  }
  const navigation = (window as { navigation?: EventTarget }).navigation
  navigation?.addEventListener('currententrychange', onNavigate)
  if (!navigation) window.addEventListener('popstate', onNavigate)
  start()
  return () => {
    stop?.()
    navigation?.removeEventListener('currententrychange', onNavigate)
    window.removeEventListener('popstate', onNavigate)
  }
}
