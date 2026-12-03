'use client'

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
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

/** An element that adds no box: its children lay out in its parent. */
const CONTENTS: CSSProperties = { display: 'contents' }

/**
 * A panel box without classes of its own (the `panels` part) fills the rest of the row when the
 * tabs stand in a column beside it. With classes, the classes size it.
 */
const PANELS_FALLBACK: CSSProperties = { flex: '1 1 auto', minWidth: 0 }

/** The progress line starts empty and grows from its start edge. Its size and colour come from its part. */
const PROGRESS_STYLE: CSSProperties = { transformOrigin: 'left center', transform: 'scaleX(0)' }
/**
 * A progress line without classes of its own: a thin line in the text colour, under the tab's
 * content. With classes, the classes set its display too (the default classes make it `absolute`).
 */
const PROGRESS_FALLBACK: CSSProperties = { display: 'block', height: '2px', backgroundColor: 'currentColor' }

/** Autoplay: a mouse must stay this long on a tab to open it, so a pointer that crosses names opens none. */
export const TABS_HOVER_DELAY_MS = 150

/** The autoplay state a pause button shows: `data-state` on the tabs and on the button. */
export type TabsPlayState = 'playing' | 'paused'

/**
 * What a site's own pause button gets (`builtinComponents({ tabsPause })`). It renders a
 * `<button>` with `buttonProps` spread on it and `label` as its text (or as its `aria-label`
 * when it shows only an icon). The tabs put it in a box that has the `pause` part's classes.
 */
export type TabsPauseProps = {
  /** "playing" while autoplay runs or holds, "paused" after a pause or a pick. */
  state: TabsPlayState
  /** The button's text: the pause label while playing, the play label while paused. */
  label: string
  /** Spread these on the `<button>`: `type`, `onClick` and `data-state`. */
  buttonProps: { type: 'button'; onClick: () => void; 'data-state': TabsPlayState }
  /** "canvas" in the editor (the button shows there, but nothing autoplays). */
  mode: BlockComponentProps['mode']
}

/** A site's pause button. On the site it must be a client component (`'use client'`). */
export type TabsPauseComponent = ComponentType<TabsPauseProps>

/**
 * Loads the pictures of a closed panel now, so they show at once when autoplay opens the panel:
 * lazy images become eager, and each one decodes ahead.
 */
export function preloadPanel(panel: Element | null | undefined): void {
  if (!panel) return
  for (const image of panel.querySelectorAll('img')) {
    if (image.getAttribute('loading') === 'lazy') image.setAttribute('loading', 'eager')
    image.decode?.().catch(() => {})
  }
}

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
export function Tabs({
  block,
  props,
  className,
  attributes,
  partAttributes,
  slots,
  mode,
  labels,
  pause: Pause,
}: BlockComponentProps & { labels?: TabsLabels; pause?: TabsPauseComponent }) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const panels = useRef<HTMLDivElement>(null)
  const pauseButton = useRef<HTMLElement>(null)
  const buttons = useRef(new Map<string, HTMLElement>())
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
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
  const playState: TabsPlayState = state === 'paused' ? 'paused' : 'playing'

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

  // While autoplay runs (so the block is on screen), the next panel's pictures load ahead.
  useEffect(() => {
    if (state !== 'running' || active === null) return
    const all = order.split(' ')
    const next = all[(all.indexOf(active) + 1) % all.length]
    const box = panels.current
    if (!box || !next) return
    preloadPanel([...box.children].find((el) => el instanceof HTMLElement && el.dataset.tabPanel === next))
  }, [state, active, order])

  const cancelHover = useCallback(() => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current)
    hoverTimer.current = null
  }, [])
  // A hover that has not opened its tab yet ends with the block.
  useEffect(() => cancelHover, [cancelHover])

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

  // Autoplay: a mouse that stays on a tab opens it (a tap is a pick). The short wait lets the
  // pointer cross other names on its way to the panel without opening them.
  const onPointerEnter = (event: PointerEvent<HTMLElement>, id: string) => {
    if (!enabled || editor || event.pointerType !== 'mouse') return
    cancelHover()
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null
      setChosen(id)
    }, TABS_HOVER_DELAY_MS)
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
    const name = textOr(label, '') || labelOf(props, L, 'tabLabel', { n: index + 1 })
    const content = item ?? name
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
    const tab = {
      ref,
      id: `${baseId}tab-${id}`,
      'aria-selected': open,
      'aria-controls': `${baseId}panel-${id}`,
      'data-tab-for': id,
      className: joinClasses(C.tab, partAttributes.tab?.className),
      style,
      onClick: () => pick(id),
      onPointerEnter: (event: PointerEvent<HTMLElement>) => onPointerEnter(event, id),
      onPointerLeave: cancelHover,
    } as const
    if (item) {
      // A tab with blocks in it is a `<div role="tab">`: a `<button>` may hold only phrasing
      // content, not headings or paragraphs. Its name is its label; its blocks describe it. Enter
      // and Space open it, as on a button. On the canvas a click selects the block (and opens the tab).
      const itemId = `${baseId}tab-${id}-item`
      return (
        <div
          {...itemAttributes}
          role="tab"
          tabIndex={open ? 0 : -1}
          {...tab}
          aria-label={name}
          aria-describedby={itemId}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return onKeyDown(event, index)
            event.preventDefault()
            pick(id)
          }}
        >
          {/* No box of its own: the blocks lay out in the tab. */}
          <div id={itemId} style={CONTENTS}>
            {item}
          </div>
          {controls ? progress(open) : null}
        </div>
      )
    }
    return (
      <button {...itemAttributes} {...CONTROL} role="tab" tabIndex={open ? 0 : -1} {...tab} type="button" onKeyDown={(event) => onKeyDown(event, index)}>
        {content}
        {controls ? progress(open) : null}
      </button>
    )
  }

  const togglePause = () => setChoice(state === 'paused' ? 'play' : 'pause')
  const pauseLabel = state === 'paused' ? labelOf(props, L, 'playLabel') : labelOf(props, L, 'pauseLabel')
  const pauseStyle = stackBelow ? { order: 2 * ids.length } : undefined
  let pauseControl: ReactNode = null
  if (controls && Pause) {
    // The site's own button, in a box with the `pause` part's classes.
    pauseControl = (
      <div
        {...CONTROL}
        ref={pauseButton as Ref<HTMLDivElement>}
        data-tabs-pause=""
        data-state={playState}
        className={partAttributes.pause?.className}
        style={pauseStyle}
      >
        <Pause state={playState} label={pauseLabel} buttonProps={{ type: 'button', onClick: togglePause, 'data-state': playState }} mode={mode} />
      </div>
    )
  } else if (controls) {
    pauseControl = (
      <button
        {...CONTROL}
        ref={pauseButton as Ref<HTMLButtonElement>}
        type="button"
        data-tabs-pause=""
        data-state={playState}
        className={partAttributes.pause?.className}
        style={pauseStyle}
        onClick={togglePause}
      >
        {pauseLabel}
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
      data-state={controls ? playState : undefined}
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
      <div
        {...partAttributes.tabs}
        {...partAttributes.panels}
        ref={panels}
        data-tabs-panels=""
        style={partAttributes.panels?.className ? undefined : PANELS_FALLBACK}
      >
        <TabsContext value={panelState}>{slots.tabs}</TabsContext>
        {pauseControl}
      </div>
    </div>
  )
}
