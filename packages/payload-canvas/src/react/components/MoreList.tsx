'use client'

import { createElement, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { ListMore } from '../render/lists'
import { MORE_ENTERING_ATTRIBUTE, revealTiming, staggerIndexes, type MoreReveal } from './moreReveal'

/** Hidden from the eye, read by screen readers (the status line). */
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

const noSubscribe = () => () => {}

/** False on the server and while hydrating, true after: the button becomes a real button then. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  )

/** The status line's words: `{count}` items just shown, `{shown}` shown in all, `{total}` loaded. */
export const DEFAULT_MORE_STATUS = '{count} more shown, {shown} of {total}'

/** `{count}`, `{shown}` and `{total}` in a status template. */
export function moreStatusText(template: string, values: { count: number; shown: number; total: number }): string {
  return template.replace(/\{(count|shown|total)\}/g, (_, key: 'count' | 'shown' | 'total') => String(values[key]))
}

export type MoreListProps = {
  /** The element around the items: `div`, `ul` or `ol`. */
  tag: 'div' | 'ul' | 'ol'
  /** The items element's attributes: its classes and the editor's slot attributes. */
  listProps: Record<string, unknown>
  /** The items: one element per item root, in order. */
  children: ReactNode
  /** Shown, batch and total counts (`ListPages.more`). */
  more: ListMore
  /** Elements each item renders (the item slot's blocks): the list hides by element. */
  roots: number
  /** The address that shows one batch more without JavaScript (`ListPages.next`). */
  next?: string
  /** The address that shows each number of batches, from 1 (`ListMore.hrefs`): the address follows the button. */
  hrefs?: string[]
  /** The button's text. */
  label: string
  /** The status line read after each press (`{count}`, `{shown}`, `{total}`). */
  status: string
  /** The `loadMore` part's classes (the button). */
  buttonClassName?: string
  /** The `pager` part's attributes (the box around the button). */
  boxProps?: Record<string, unknown>
  /** On the canvas: the address never changes. */
  canvas?: boolean
  /** How the next batch comes in (`moreReveal`): `rise` (default), `fade` or `none`. */
  reveal?: MoreReveal
}

/** Room around the list that the sweep's clip never cuts: shadows, focus rings and hover lifts. */
const CLIP_ROOM = '100vmax'

/** A list's running reveal: its animations, and the items that carry `data-entering`. */
type Reveal = { animations: Animation[]; entering: HTMLElement[] }

/** Ends a reveal at its last frame (a new press, or the list leaving). */
function settleReveal(reveal: Reveal) {
  for (const animation of reveal.animations.splice(0)) animation.cancel()
  for (const element of reveal.entering.splice(0)) {
    element.removeAttribute(MORE_ENTERING_ATTRIBUTE)
    element.style.removeProperty('--more-index')
  }
}

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * A collection list with a "Load more" button (`paginate: "more"`). Every loaded item is in the
 * page; the ones past `shown` are hidden with a scoped `display: none`, so search engines see them
 * all and their pictures (lazy) load only when they show. A press shows one batch more in place:
 * focus moves to the first new item, a status line tells screen readers how many came, and the
 * address takes the new number of batches (`?page=3`), so a reload keeps them. Without JavaScript
 * the button is a link to the address with one batch more, which the server renders the same way.
 *
 * The batch comes in by `reveal` (moreReveal.ts): the items fade (and rise) in reading order, while
 * the list's bottom edge sweeps down to its new height and the button rides it. Reduced motion: at once.
 */
export function MoreList({ tag, listProps, children, more, roots, next, hrefs, label, status, buttonClassName, boxProps, canvas, reveal = 'rise' }: MoreListProps) {
  const id = useId()
  const listId = `more${id.replace(/[^\w-]/g, '')}`
  // The parent keys this component by the server's counts, so a new render from the server (a
  // filter, another address) starts again from its count.
  const [shown, setShown] = useState(more.shown)
  const [message, setMessage] = useState('')
  const hydrated = useHydrated()
  const boxRef = useRef<HTMLDivElement>(null)
  // The running reveal: a new press (or the list leaving) ends it at its last frame.
  const running = useRef<Reveal>({ animations: [], entering: [] })
  const settle = () => settleReveal(running.current)
  useEffect(() => {
    const current = running.current
    return () => settleReveal(current)
  }, [])

  const step = Math.max(more.batch, 1)
  const perItem = Math.max(roots, 1)
  const showMore = () => {
    const before = shown
    const after = Math.min(before + step, more.total)
    if (after <= before) return
    settle()
    const list = document.getElementById(listId)
    const animate = reveal !== 'none' && !!list && typeof list.animate === 'function' && !reducedMotion()
    const listBottom = animate ? list.getBoundingClientRect().bottom : 0
    const boxTop = animate ? (boxRef.current?.getBoundingClientRect().top ?? 0) : 0
    // Show them now, so focus can move to the first new item (the button may be gone).
    flushSync(() => {
      setShown(after)
      setMessage(moreStatusText(status, { count: after - before, shown: after, total: more.total }))
    })
    const fresh = list ? (Array.from(list.children).slice(before * perItem, after * perItem) as HTMLElement[]) : []
    if (animate && fresh.length) enter(list, fresh, listBottom, boxTop)
    const item = fresh[0]
    if (item) {
      if (!item.hasAttribute('tabindex') && item.tabIndex < 0) item.setAttribute('tabindex', '-1')
      item.focus({ preventScroll: true })
      // The page stays put, unless the first new item is wholly below the screen: then it comes
      // up just into view (gently, or at once under reduced motion).
      const top = item.getBoundingClientRect().top
      if (top > window.innerHeight) window.scrollBy({ top: top - window.innerHeight * 0.6, behavior: reducedMotion() ? 'auto' : 'smooth' })
    }
    const href = hrefs?.[Math.ceil(after / step) - 1]
    if (!canvas && href) {
      try {
        window.history.replaceState(window.history.state, '', new URL(href, window.location.href).href)
      } catch {
        // A sandboxed frame: the list still shows them.
      }
    }
  }

  /** The batch comes in: each item fades (and rises) in reading order; the edge and the button sweep down. */
  const enter = (list: HTMLElement, fresh: HTMLElement[], listBottom: number, boxTop: number) => {
    const style = window.getComputedStyle(list)
    const timing = revealTiming((name) => style.getPropertyValue(name), reveal)
    if (timing.duration <= 0) return
    const indexes = staggerIndexes(
      fresh.map((element) => element.getBoundingClientRect()),
      window.innerHeight,
      style.direction === 'rtl',
    )
    const { animations, entering } = running.current
    entering.push(...fresh)
    fresh.forEach((element, at) => {
      const index = indexes[at] ?? 0
      element.setAttribute(MORE_ENTERING_ATTRIBUTE, '')
      element.style.setProperty('--more-index', String(index))
      const options: KeyframeAnimationOptions = { duration: timing.duration, easing: timing.ease, delay: index * timing.stagger, fill: 'backwards' }
      const fade = element.animate({ opacity: [0, 1] }, options)
      animations.push(fade)
      // Added to the item's own translate, so an item that moves by itself keeps moving.
      if (timing.distance !== '0px') animations.push(element.animate({ translate: [`0 ${timing.distance}`, '0 0'] }, { ...options, composite: 'add' }))
      fade.finished
        .then(() => {
          element.removeAttribute(MORE_ENTERING_ATTRIBUTE)
          element.style.removeProperty('--more-index')
        })
        .catch(() => {})
    })
    // The edge: the list keeps its old bottom and opens down to the new one (a clip, so nothing
    // moves twice); the button starts where it was and rides the edge.
    const grown = list.getBoundingClientRect().bottom - listBottom
    const sweep: KeyframeAnimationOptions = { duration: timing.duration, easing: timing.ease }
    if (grown > 0) {
      const room = CLIP_ROOM
      animations.push(list.animate({ clipPath: [`inset(-${room} -${room} ${grown}px -${room})`, `inset(-${room} -${room} 0px -${room})`] }, sweep))
    }
    const box = boxRef.current
    const moved = box ? box.getBoundingClientRect().top - boxTop : 0
    if (box && moved > 0) animations.push(box.animate({ transform: [`translateY(${-moved}px)`, 'none'] }, sweep))
  }

  const hideFrom = shown * perItem
  const left = shown < more.total
  const css = left ? `[data-list-more="${listId}"]>:nth-child(n+${hideFrom + 1}){display:none!important}` : ''
  const button = !left ? null : hydrated ? (
    <button type="button" aria-controls={listId} data-load-more="" className={buttonClassName} onClick={showMore}>
      {label}
    </button>
  ) : (
    <a href={next ?? '?'} data-load-more="" className={buttonClassName}>
      {label}
    </a>
  )
  const boxStyle = { ...(boxProps?.style as CSSProperties | undefined), overflowAnchor: 'none' } as CSSProperties
  return (
    <>
      {css && <style>{css}</style>}
      {createElement(tag, { ...listProps, id: listId, 'data-list-more': listId }, children)}
      {button && (
        // overflow-anchor: none, so the browser never picks the button as the scroll anchor and
        // scrolls the page after it as the list grows.
        <div {...boxProps} ref={boxRef} style={boxStyle}>
          {button}
        </div>
      )}
      <output style={VISUALLY_HIDDEN}>{message}</output>
    </>
  )
}
