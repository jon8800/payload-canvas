'use client'

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { joinClasses, labelOf, textOr } from '../../../blocks/client/helpers'
import {
  autoplaySeconds,
  stackBelowOf,
  TABS_CLASS_MAP as C,
  TABS_CSS,
  TABS_LABELS,
  TABS_PROGRESS_ANIMATION,
  TABS_STACK_WIDTHS,
} from '../../../blocks/client/tabs'
import { useCanvasMode } from '../../render/canvasMode'
import { CANVAS_CONTROL_ATTRIBUTE, useCanvasReveal } from '../../render/reveal'
import type { BlockComponentProps } from '../../render/types'
import { TabsContext, type TabItem, type TabsState } from './tabsContext'

export type TabsLabels = Partial<typeof TABS_LABELS>

/** On the canvas a click on a tab opens it, as on the site, and does not select the block. */
const CONTROL = { [CANVAS_CONTROL_ATTRIBUTE]: '' }

/** The panels' box fills the rest of the row when the tabs stand in a column beside it. */
const PANELS_STYLE: CSSProperties = { flex: '1 1 auto', minWidth: 0 }

/** The progress line starts empty and grows from its start edge. Its size and colour come from its part. */
const PROGRESS_STYLE: CSSProperties = { display: 'block', transformOrigin: 'left center', transform: 'scaleX(0)' }
/** A progress line without classes of its own: a thin line in the text colour, under the tab's content. */
const PROGRESS_FALLBACK: CSSProperties = { height: '2px', backgroundColor: 'currentColor' }

/** Autoplay runs while the middle of the window shows part of the block. */
const VISIBLE_MARGIN = '-20% 0px -20% 0px'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const reducedMotion = () => window.matchMedia(REDUCED_MOTION).matches
const subscribeReducedMotion = (onChange: () => void) => {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
/** Calls `done` after `ms`. The returned function cancels it and gives the time it ran, in ms. */
function startTimer(ms: number, done: () => void): () => number {
  const started = Date.now()
  const timer = setTimeout(done, ms)
  return () => {
    clearTimeout(timer)
    return Date.now() - started
  }
}

const never = () => false
const unknown = () => null
const noSubscription = () => () => {}

/**
 * The tab a key moves to from tab `index` of `count` (WAI-ARIA tabs pattern): the arrow keys of
 * the row's direction step and wrap around, Home and End jump to the ends. Null for other keys.
 */
export function tabStep(key: string, index: number, count: number, vertical: boolean): number | null {
  if (count <= 0) return null
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === (vertical ? 'ArrowDown' : 'ArrowRight')) return (index + 1) % count
  if (key === (vertical ? 'ArrowUp' : 'ArrowLeft')) return (index - 1 + count) % count
  return null
}

export type AutoplayInput = {
  /** The block's `autoplay` prop. */
  enabled: boolean
  /** The editor's canvas or a thumbnail: never autoplays. */
  editor: boolean
  /** The tabs show as a list (small screens). Null: the width is not known yet. */
  stacked: boolean | null
  /** The number of tabs. */
  count: number
  /** The visitor's choice: "pause" after the pause button or a picked tab, "play" after the play button. */
  choice: 'play' | 'pause' | null
  /** The visitor asks for less motion. */
  reduced: boolean
  /** The block is on screen. */
  visible: boolean
  /** A mouse pointer is over the block (not over the pause button). */
  hovered: boolean
  /** The keyboard focus is in the block (not on the pause button). */
  focused: boolean
}

export type AutoplayState = 'off' | 'paused' | 'held' | 'running'

/**
 * The autoplay state. "off": no autoplay (not set, in the editor, as a list, one tab). "paused":
 * the visitor paused it or picked a tab, or asks for less motion (the button shows "Play").
 * "held": it waits (off screen, pointer or focus inside) and goes on from where it was.
 * "running": the open tab's time runs.
 */
export function autoplayState(input: AutoplayInput): AutoplayState {
  if (!input.enabled || input.editor || input.stacked === true || input.count < 2) return 'off'
  if (input.choice === 'pause' || (input.choice === null && input.reduced)) return 'paused'
  if (!input.visible || input.hovered || input.focused) return 'held'
  return 'running'
}

/**
 * Tabs: a row of tabs (`role="tablist"`) and their panels, both made from the tab blocks in the
 * "tabs" slot (see `Tab`). One panel shows at a time; the first one at first. Roving focus: only
 * the open tab is in the Tab order, and the arrow keys move between tabs. On the canvas a click on
 * a tab opens it, and selecting a block opens the tab that holds it.
 *
 * Autoplay (`autoplay`) opens the next tab every `seconds` while the block is on screen, with a
 * pause button and a progress line on the open tab. Pointing at a tab opens it. It holds while the
 * pointer or the focus is inside, and stops when the visitor picks a tab or pauses it. With
 * reduced motion it starts paused. As a list (`stackBelow`, small screens) there are no tabs:
 * every tab shows its panel under it, and nothing autoplays.
 */
export function Tabs({ block, props, className, attributes, partAttributes, slots, mode, labels }: BlockComponentProps & { labels?: TabsLabels }) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const panels = useRef<HTMLDivElement>(null)
  const pauseButton = useRef<HTMLButtonElement>(null)
  const buttons = useRef(new Map<string, HTMLElement>())
  const [chosen, setChosen] = useState<string | null>(null)
  const [choice, setChoice] = useState<'play' | 'pause' | null>(null)
  const [visible, setVisible] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const canvasMode = useCanvasMode()
  const canvas = mode === 'canvas'
  const editor = canvas || canvasMode !== 'site'
  const vertical = props.vertical === true
  const enabled = props.autoplay === true
  const seconds = autoplaySeconds(props.seconds)
  const stackBelow = stackBelowOf(props.stackBelow)
  const baseId = useId()
  const tabs = (block.slots?.tabs ?? []).filter((tab) => canvas || !tab.hidden)
  const ids = tabs.map((tab) => tab.id)
  const active = chosen !== null && ids.includes(chosen) ? chosen : (ids[0] ?? null)
  const L = labels ? { ...TABS_LABELS, ...labels } : TABS_LABELS

  // As a list below the width. The server does not know the width (null); until the page runs,
  // the CSS shows the layout that fits the width.
  const wide = stackBelow ? `(min-width: ${TABS_STACK_WIDTHS[stackBelow]})` : null
  const subscribeWidth = useCallback(
    (onChange: () => void) => {
      if (!wide) return () => {}
      const query = window.matchMedia(wide)
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    [wide],
  )
  const readWidth = useCallback(() => (wide ? !window.matchMedia(wide).matches : false), [wide])
  const stacked = useSyncExternalStore(stackBelow ? subscribeWidth : noSubscription, readWidth, stackBelow ? unknown : never)
  const reduced = useSyncExternalStore(subscribeReducedMotion, reducedMotion, never)

  const state = autoplayState({ enabled, editor, stacked, count: ids.length, choice, reduced, visible, hovered, focused })
  // The pause button and the progress line: also in the editor, so they can be styled there.
  const controls = enabled && stacked !== true && ids.length > 1
  const timing = state === 'running' || state === 'held'

  // Autoplay: the block is on screen.
  const watches = enabled && !editor
  useEffect(() => {
    if (!watches) return
    const element = root.current
    const Observer = window.IntersectionObserver
    if (!element || !Observer) {
      setVisible(true)
      return
    }
    const observer = new Observer(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { rootMargin: VISIBLE_MARGIN })
    observer.observe(element)
    return () => observer.disconnect()
  }, [watches])

  // The time left on the open tab. A new tab, or autoplay that starts again after a pause, starts
  // from the full time (as the progress line does). A hold keeps what is left.
  const cycle = `${active} ${seconds} ${state === 'paused' || state === 'off'}`
  const left = useRef({ cycle, ms: seconds * 1000 })
  const order = ids.join(' ')
  useEffect(() => {
    if (left.current.cycle !== cycle) left.current = { cycle, ms: seconds * 1000 }
    if (state !== 'running' || active === null) return
    const all = order.split(' ')
    const next = all[(all.indexOf(active) + 1) % all.length] ?? null
    const time = left.current
    const stop = startTimer(time.ms, () => setChosen(next))
    return () => {
      time.ms = Math.max(0, time.ms - stop())
    }
  }, [state, active, order, cycle, seconds, left])

  // Canvas: selecting a block opens the tab that holds it (in its panel, or in its tab), only for
  // this block's own tabs, not for tabs nested in it.
  useCanvasReveal(root, (target) => {
    for (let el: HTMLElement | null = target; el && el !== root.current; el = el.parentElement) {
      if (el.parentElement === panels.current && el.dataset.tabPanel) return setChosen(el.dataset.tabPanel)
      if (el.parentElement === list.current && el.dataset.tabFor) return setChosen(el.dataset.tabFor)
    }
  })

  /** The visitor picks a tab: it opens, and autoplay stops. */
  const pick = (id: string) => {
    setChosen(id)
    if (enabled) setChoice('pause')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const to = tabStep(event.key, index, ids.length, vertical)
    if (to === null) return
    event.preventDefault()
    const id = ids[to]!
    pick(id)
    buttons.current.get(id)?.focus()
  }

  // Autoplay: pointing at a tab opens it (a mouse only; a tap is a pick).
  const onPointerEnter = (event: PointerEvent<HTMLElement>, id: string) => {
    if (enabled && !editor && event.pointerType === 'mouse') setChosen(id)
  }

  const progress = (open: boolean) => {
    const own = partAttributes.progress?.className
    const style: CSSProperties = { ...PROGRESS_STYLE, ...(own ? {} : PROGRESS_FALLBACK) }
    if (open && timing) {
      style.animationName = TABS_PROGRESS_ANIMATION
      style.animationDuration = `${seconds}s`
      style.animationTimingFunction = 'linear'
      style.animationFillMode = 'forwards'
      style.animationPlayState = state === 'held' ? 'paused' : 'running'
    }
    return <span aria-hidden="true" data-tabs-progress="" className={own} style={style} />
  }

  const renderTab = ({ id, label, item, itemAttributes }: TabItem): ReactNode => {
    const index = ids.indexOf(id)
    const content = item ?? (textOr(label, '') || labelOf(props, L, 'tabLabel', { n: index + 1 }))
    const style = stackBelow ? { order: 2 * index } : undefined
    const ref = (el: HTMLElement | null) => {
      if (el) buttons.current.set(id, el)
      else buttons.current.delete(id)
    }
    if (stacked) {
      return (
        <div {...itemAttributes} ref={ref} data-tab-for={id} className={partAttributes.tab?.className} style={style}>
          {content}
        </div>
      )
    }
    const open = id === active
    return (
      <button
        {...itemAttributes}
        // A tab with blocks in it: a click on the canvas selects the block (which opens the tab).
        {...(item ? {} : CONTROL)}
        ref={ref}
        type="button"
        role="tab"
        id={`${baseId}tab-${id}`}
        aria-selected={open}
        aria-controls={`${baseId}panel-${id}`}
        tabIndex={open ? 0 : -1}
        data-tab-for={id}
        className={joinClasses(C.tab, partAttributes.tab?.className)}
        style={style}
        onClick={() => pick(id)}
        onKeyDown={(event) => onKeyDown(event, index)}
        onPointerEnter={(event) => onPointerEnter(event, id)}
      >
        {content}
        {controls ? progress(open) : null}
      </button>
    )
  }

  const shared = {
    active,
    tabId: (id: string) => `${baseId}tab-${id}`,
    panelId: (id: string) => `${baseId}panel-${id}`,
    panelClassName: partAttributes.panel?.className,
    stacked,
    stackable: stackBelow !== null,
    order: (id: string) => (stackBelow ? 2 * ids.indexOf(id) : undefined),
    renderTab,
  }
  const tabState: TabsState = { ...shared, pass: 'tab' }
  const panelState: TabsState = { ...shared, pass: 'panel' }

  return (
    // The pointer and focus handlers only hold autoplay; the tabs and the button are the controls.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      {...attributes}
      ref={root}
      className={className}
      data-tabs=""
      data-tabs-stack={stackBelow ?? undefined}
      onPointerOver={(event) => setHovered(event.pointerType === 'mouse' && !pauseButton.current?.contains(event.target as Node))}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => setFocused((event.target as Element) !== pauseButton.current)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      {stackBelow || enabled ? (
        // React puts this once in the page's head, however many tabs blocks the page has.
        <style href="builder-tabs" precedence="default">
          {TABS_CSS}
        </style>
      ) : null}
      <div
        ref={list}
        role={stacked ? undefined : 'tablist'}
        aria-label={stacked ? undefined : textOr(props.label, '') || undefined}
        aria-orientation={vertical && !stacked ? 'vertical' : undefined}
        data-tabs-list=""
        className={partAttributes.list?.className}
      >
        <TabsContext value={tabState}>{slots.tabs}</TabsContext>
      </div>
      <div {...partAttributes.tabs} ref={panels} data-tabs-panels="" style={PANELS_STYLE}>
        <TabsContext value={panelState}>{slots.tabs}</TabsContext>
        {controls ? (
          <button
            {...CONTROL}
            ref={pauseButton}
            type="button"
            data-tabs-pause=""
            className={partAttributes.pause?.className}
            style={stackBelow ? { order: 2 * ids.length } : undefined}
            onClick={() => setChoice(state === 'paused' ? 'play' : 'pause')}
          >
            {state === 'paused' ? labelOf(props, L, 'playLabel') : labelOf(props, L, 'pauseLabel')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
