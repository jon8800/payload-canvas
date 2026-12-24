'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import { deepestBlockAt, type Block } from '../../core'
import { scrollMeasurement } from '../../core/measurement'
import type { CanvasMeasurement } from '../../core/types'
import { unwrap, type CanvasGround, type CanvasToAdmin } from '../../protocol'
import { ancestors } from './actions'
import { CANVAS_LOADING, canvasLoadStep, groundScheme, groundVariables, loadGround, saveGround, type CanvasLoad } from './canvasGround'
import { dragModeChoice, dropOutlinesChoice, prefersReducedMotion, useDragModeSetting, useDropOutlines } from './dnd/mode'
import { dropAt } from './dnd/smooth'
import { BlockIcon, Icon } from './icons'
import {
  applyInlineChange,
  applyInlineJoin,
  applyInlineSplit,
  boundHint,
  endRegionInline,
  inlineEditing,
  noteInlineStart,
  refuseLockedInline,
  stopInlineEditing,
} from './inline'
import { regionAt, selectOwner } from './regions/select'
import { partAt, samePart } from './parts/select'
import { blockName } from './names'
import { collapsePath } from './crumbs'
import { MenuButton } from './menu/Menu'
import { playMotion } from './motion/play'
import { useCanvasMenus } from './menu/useCanvasMenus'
import { cursorAt } from './live'
import { FollowFrame } from './live/PresenceUI'
import { bindPanelsKey } from './layout/collapse'
import { FrameResize } from './layout/FrameResize'
import { fillsStage, frameLayout, type ZoomMode } from './layout/frameWidth'
import { PanelToggle } from './layout/PanelToggle'
import { imageEditor, updateImageEditor, uploadImage } from './media/actions'
import { EmptyStart } from './empty/EmptyStart'
import { EDGE_BAND, INSERT_BUTTON, insertSpotAt, sameSpot } from './insert/spots'
import { Overlay } from './Overlay'
import { CommentLayer } from './comments/CommentLayer'
import { useRuntime, type Runtime } from './runtime'
import { editedFormIds } from './sharedForm'
import { bindShortcuts } from './shortcuts'
import { blockToAdd } from './selection'
import { useEditor } from './store'
import { postContext, templateContext } from './templates/state'
import { BREAKPOINT_NAMES, breakpointAt, breakpointWidths, useStyleTokens, withFallback } from './styles/tokens'
import { deviceForWidth } from './styles/viewport'
import { sameItems, useValue } from './valueStore'

const NO_PATH: never[] = []

/** Space between the stage edge and the frame. */
const STAGE_PADDING = 24
const NOTICE_MS = 1800
const WARNING_MS = 5000
/** The loading state ends after this long at the latest, so a canvas that failed to start shows its problem. */
const CANVAS_LOADING_MAX_MS = 20_000
/** Times for the canvas to render a new block before it scrolls to it. */
const REVEAL_DELAYS_MS = [120, 600]
/** The "+" stays this long after the pointer leaves the canvas, so the pointer can reach it. */
const SPOT_LINGER_MS = 160
/** Width of a container's edge band for the "+", in screen pixels. */
const SPOT_BAND_PX = 10
/** No "+" this close to the selected block's own edge, in screen pixels. */
const SELECTED_EDGE_PX = 4

export function Canvas() {
  const runtime = useRuntime()
  const { iframeRef, pointerLock, config } = runtime
  useCanvasMenus(runtime)
  const width = useEditor(runtime.store, (s) => s.canvasWidth)
  const locked = useValue(pointerLock)
  const error = useValue(runtime.canvasError)
  const viewportRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ width: 0, height: 0 })
  // Until the canvas shows the layout, the iframe stays invisible and the frame shows the loading
  // state, in the canvas page's colors from its last load (see canvasGround.ts).
  // The editor renders the canvas in the browser only (after its live session), so storage is there.
  const [ground, setGround] = useState<CanvasGround | null>(() => (typeof window === 'undefined' ? null : loadGround(config.canvasPath)))
  const [load, setLoad] = useState<CanvasLoad>(CANVAS_LOADING)
  // A canvas that never shows (its page failed before React ran) must not hide behind the loading state.
  useEffect(() => {
    if (load.shown) return
    const timer = window.setTimeout(() => setLoad((current) => ({ ...current, shown: true })), CANVAS_LOADING_MAX_MS)
    return () => window.clearTimeout(timer)
  }, [load])

  // Track the space the stage offers. The frame fills it (desktop) or zooms out to fit.
  // Whole pixels, rounded down: `clientWidth` rounds a fractional width up (125 % display scaling),
  // and a frame 0.3 px wider than the stage made the stage scroll sideways.
  useLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const measure = () =>
      setStage((current) => {
        const next = {
          width: Math.max(0, Math.floor(el.getBoundingClientRect().width) - STAGE_PADDING * 2),
          height: Math.max(0, el.clientHeight - STAGE_PADDING * 2),
        }
        return current.width === next.width && current.height === next.height ? current : next
      })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Fluid (no fixed width) fills a stage at least as wide as the desktop, at 100 %. On a narrower
  // stage (a laptop with both panels open) it shows the desktop width zoomed out to fit, so the
  // canvas never shows the phone layout without saying so (layout/frameWidth.ts). A fixed width
  // wider than the stage zooms out to fit too.
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit')
  // Another device (or Fluid) starts at Fit: a manual zoom belongs to the frame it was set for.
  // A custom width (resize handles, the width box) keeps it.
  const [zoomWidth, setZoomWidth] = useState(width)
  if (zoomWidth !== width) {
    setZoomWidth(width)
    if (deviceForWidth(width) !== null && zoomMode !== 'fit') setZoomMode('fit')
  }
  // A canvas that fills the stage has no zoom: a zoom set on the scaled desktop does not come back.
  const fills = fillsStage(width, stage.width)
  if (fills && zoomMode !== 'fit') setZoomMode('fit')
  const { width: frameWidth, fit, zoom } = frameLayout(width, stage.width, zoomMode)
  useEffect(() => runtime.frame.set({ width: frameWidth, zoom }), [runtime, frameWidth, zoom])
  // The stage scrolls sideways only when the zoomed frame is wider than the stage (a fixed zoom).
  // Otherwise it clips: while the zoom eases to a new value, the scaled frame is wider for a moment.
  const scrolls = stage.width > 0 && frameWidth * zoom > stage.width + 0.5

  // Iframe -> admin messages.
  useEffect(() => {
    const { store, measurement, drag } = runtime
    const inline = inlineEditing(runtime)
    let spotTimer = 0
    const setSpot = (spot: ReturnType<typeof insertSpotAt>) => {
      window.clearTimeout(spotTimer)
      if (!sameSpot(spot, runtime.insertSpot.get())) runtime.insertSpot.set(spot)
    }
    type PointerMessage = Extract<CanvasToAdmin, { type: 'pointer' }>
    // Pointer moves are handled once per animation frame, with the latest position: a fast mouse
    // sends more moves than the screen shows, and each one runs hit tests over every block.
    // A click or a leave runs at once and drops a waiting move.
    let pendingMove: PointerMessage | null = null
    // The last full measurement: a page scroll moves it (`scrolled`).
    let measured: CanvasMeasurement | null = null
    let moveFrame = 0
    const onPointer = (message: PointerMessage) => {
      // Others see this pointer, relative to the block under it.
      if (message.kind === 'leave') runtime.pointer.set(null)
      else {
        const m = measurement.get()
        if (m) runtime.pointer.set(cursorAt(store.getState().layout, m, message))
      }
      if (drag.get()) {
        setSpot(null)
        return
      }
      if (message.kind === 'leave') {
        store.hover(null)
        runtime.regions?.hovered.set(null)
        runtime.frameParts.hovered.set(null)
        window.clearTimeout(spotTimer)
        spotTimer = window.setTimeout(() => runtime.insertSpot.set(null), SPOT_LINGER_MS)
        return
      }
      // Over a canvas control (a carousel's arrow): it acts as on the site, so no hover and no "+".
      if (message.control) {
        store.hover(null)
        runtime.regions?.hovered.set(null)
        runtime.frameParts.hovered.set(null)
        setSpot(null)
        return
      }
      const m = measurement.get()
      if (!m) return
      const { layout } = store.getState()
      const hit = deepestBlockAt(layout, m, message)
      // Over no block: maybe over a fixed region of the page frame.
      const region = !hit && runtime.regions ? regionAt(m, message) : null
      if (runtime.regions && runtime.regions.hovered.get() !== region) runtime.regions.hovered.set(region)
      // Over a part that shows another builder document (the site's header or footer).
      const part = !hit && !region ? partAt(m, message) : null
      if (!samePart(runtime.frameParts.hovered.get(), part)) runtime.frameParts.hovered.set(part)
      if (message.kind === 'move') {
        store.hover(hit)
        const band = Math.max(EDGE_BAND, SPOT_BAND_PX / (runtime.frame.get().zoom || 1))
        // Not on the selected block's own edges, where its frame, name tag and action bar are.
        const { selectedId } = store.getState()
        const selected = selectedId ? { id: selectedId, tolerance: SELECTED_EDGE_PX / (runtime.frame.get().zoom || 1) } : undefined
        const button = INSERT_BUTTON / (runtime.frame.get().zoom || 1)
        // The hit test above is the one the spot needs: it is not run twice.
        setSpot(inline.get() ? null : insertSpotAt(layout, runtime.config.blocks, m, message, { band, selected, button, hit }))
      }
      // Several blocks: a click with Shift, Ctrl or ⌘. Over no block it keeps the selection.
      if (message.kind === 'click' && message.add && !runtime.contentMode.get()) {
        if (hit) store.toggleSelected(blockToAdd(layout, store.getState().selectedId, hit))
        return
      }
      if (message.kind === 'click') {
        runtime.frameParts.selected.set(part)
        if (region && runtime.regions) runtime.regions.selected.set(region)
        else {
          runtime.regions?.selected.set(null)
          store.select(hit)
        }
      }
    }
    const runPendingMove = () => {
      moveFrame = 0
      const message = pendingMove
      pendingMove = null
      if (message) onPointer(message)
    }
    const onMessage = (event: MessageEvent) => {
      const message = unwrap<CanvasToAdmin>(event, iframeRef.current?.contentWindow)
      if (!message) return
      switch (message.type) {
        case 'ready':
          // A reloaded canvas has no editing session.
          inline.set(null)
          setLoad((current) => canvasLoadStep(current, message))
          sendAll()
          return
        case 'painted':
          setLoad((current) => canvasLoadStep(current, message))
          setGround(message.ground)
          saveGround(runtime.config.canvasPath, message.ground)
          return
        case 'measure':
        case 'scrolled': {
          if (message.type === 'measure') measured = message.measurement
          if (!measured) return
          // Always from the last full measurement, so rounding never adds up.
          measurement.set(message.type === 'measure' ? message.measurement : scrollMeasurement(measured, message.scroll))
          // Rects moved under a still pointer (scroll, resize): refresh the drop target.
          const current = drag.get()
          if (current?.pointer) drag.set({ ...current, ...dropAt(runtime, current.pointer, current.source) })
          return
        }
        case 'pointer': {
          if (message.kind === 'move') {
            pendingMove = message
            if (!moveFrame) moveFrame = requestAnimationFrame(runPendingMove)
            return
          }
          cancelAnimationFrame(moveFrame)
          moveFrame = 0
          pendingMove = null
          onPointer(message)
          return
        }
        case 'key':
          // Escape in the canvas during a drag cancels the drag: dnd-kit listens on the admin window.
          if (message.key === 'escape' && drag.get()) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
            return
          }
          runtime.runKey(message.key)
          return
        case 'error':
          runtime.canvasError.set(message.message)
          setLoad((current) => canvasLoadStep(current, message))
          return
        case 'inlineStart':
          selectOwner(runtime, message)
          if (refuseLockedInline(runtime, message)) return
          noteInlineStart(runtime, message)
          inline.set({
            session: message.session,
            id: message.id,
            path: message.path,
            kind: message.kind,
            format: null,
            linkRequest: 0,
            ...(message.region ? { region: message.region } : {}),
          })
          store.hover(null)
          return
        case 'inlineChange':
          applyInlineChange(runtime, message)
          return
        case 'inlineEnd':
          if (inline.get()?.session === message.session) inline.set(null)
          if (message.region) endRegionInline(runtime, message)
          return
        case 'inlineSplit':
          applyInlineSplit(runtime, message)
          return
        case 'inlineJoin':
          applyInlineJoin(runtime, message)
          return
        case 'inlineFormat': {
          const current = inline.get()
          if (current?.session === message.session) inline.set({ ...current, format: message.format })
          return
        }
        case 'inlineLink': {
          const current = inline.get()
          if (current?.session === message.session) inline.set({ ...current, linkRequest: Date.now() })
          return
        }
        case 'inlineRefused':
          if (message.reason === 'bound') runtime.notify(boundHint(message.field ?? ''))
          else runtime.warn('This rich text has content the canvas cannot edit. Edit it in the inspector.')
          return
        case 'imageHover': {
          const current = imageEditor(runtime).get()
          const dropping = Boolean(message.dropping)
          if (JSON.stringify(current.hover) !== JSON.stringify(message.target) || current.dropping !== dropping) {
            updateImageEditor(runtime, { hover: message.target, dropping })
          }
          return
        }
        case 'imageEdit':
          selectOwner(runtime, message.target)
          updateImageEditor(runtime, { hover: message.target, open: { target: message.target, spot: 0, at: Date.now() } })
          return
        case 'imageDrop': {
          const spot = message.target.spots[0]
          if (!spot) return
          const accepted = spot.kind === 'video' ? 'video/' : 'image/'
          if (!message.file.type.startsWith(accepted)) {
            runtime.warn(spot.kind === 'video' ? 'Drop a video file to replace this video.' : 'Drop an image file to replace this image.')
            return
          }
          selectOwner(runtime, message.target)
          void uploadImage(runtime, message.target, spot.path, message.file)
        }
      }
    }
    // A press anywhere in the admin, outside the rich text toolbar, ends inline editing.
    const onPointerDown = (e: PointerEvent) => {
      if (!inline.get()) return
      if (e.target instanceof Element && e.target.closest('[data-inline-toolbar]')) return
      stopInlineEditing(runtime)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    const sendAll = () => {
      // The canvas renders the layout in the editor's locale (`view`).
      const { view, selectedId, hoveredId, locale } = store.getState()
      // Before `init`, so the first load of related documents already uses the locale.
      runtime.postToCanvas({ type: 'locale', locale })
      runtime.postToCanvas({ type: 'init', init: runtime.canvasInit })
      // Before the layout, so a template's first render already has its document.
      if (runtime.template.get().isTemplate) postContext(iframeRef.current, templateContext(runtime.template.get()))
      runtime.postToCanvas({ type: 'layout', layout: view })
      runtime.postToCanvas({ type: 'selection', selectedId, hoveredId })
      runtime.postToCanvas({ type: 'motionPlay', on: playMotion(runtime).get() })
    }
    window.addEventListener('message', onMessage)
    // The iframe may already be listening (it loaded before this effect ran).
    sendAll()
    return () => {
      window.clearTimeout(spotTimer)
      cancelAnimationFrame(moveFrame)
      window.removeEventListener('message', onMessage)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [runtime, iframeRef])

  // Shortcuts the canvas script does not forward (copy, paste, duplicate, help). Same origin, so
  // the admin listens on the iframe document directly. Rebinds when the iframe reloads.
  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe) return
    let unbind: (() => void) | null = null
    const bind = () => {
      unbind?.()
      const doc = iframe.contentDocument
      if (!doc) {
        unbind = null
        return
      }
      const offShortcuts = bindShortcuts(runtime, doc, { forwarded: true })
      // Ctrl+\ hides or shows the side panels also while the canvas has the focus.
      const offPanels = bindPanelsKey(runtime, doc)
      unbind = () => {
        offShortcuts()
        offPanels()
      }
    }
    if (iframe.contentDocument?.readyState === 'complete') bind()
    iframe.addEventListener('load', bind)
    return () => {
      iframe.removeEventListener('load', bind)
      unbind?.()
    }
  }, [runtime, iframeRef])

  // Admin -> iframe: the template's sample document, whenever it changes.
  useEffect(() => {
    if (!runtime.template.get().isTemplate) return
    let last = templateContext(runtime.template.get())
    return runtime.template.subscribe(() => {
      const next = templateContext(runtime.template.get())
      if (next?.doc === last?.doc && next?.collection === last?.collection) return
      last = next
      postContext(iframeRef.current, next)
    })
  }, [runtime, iframeRef])

  // Admin -> iframe: send the layout and the selection whenever they change.
  useEffect(() => {
    let last = runtime.store.getState()
    let reveal: number[] = []
    const formsCollection = runtime.config.forms?.collection ?? null
    let edited = formsCollection ? editedFormIds(last.layout) : new Set<string>()
    const unsubscribe = runtime.store.subscribe(() => {
      const next = runtime.store.getState()
      // A saved form's edit ended (the publish wrote it, or Discard changes): the canvas loads the
      // form again, so it shows the form as stored now.
      if (formsCollection && next.layout !== last.layout) {
        const now = editedFormIds(next.layout)
        for (const id of edited) if (!now.has(id)) runtime.postToCanvas({ type: 'docChanged', collection: formsCollection, id })
        edited = now
      }
      // Another language: the canvas loads related documents and server blocks in it again.
      if (next.locale !== last.locale) runtime.postToCanvas({ type: 'locale', locale: next.locale })
      if (next.view !== last.view) {
        runtime.postToCanvas({ type: 'layout', layout: next.view })
        // The "+" belongs to the old layout. The next pointer move places it again.
        runtime.insertSpot.set(null)
      }
      // Another block selected (or the edited block deleted): inline editing ends.
      const editing = inlineEditing(runtime).get()
      if (editing && next.selectedId !== editing.id && next.selectedId !== last.selectedId) stopInlineEditing(runtime)
      if (next.selectedId !== last.selectedId || next.hoveredId !== last.hoveredId) {
        runtime.postToCanvas({ type: 'selection', selectedId: next.selectedId, hoveredId: next.hoveredId })
      }
      // A new block selected in the same edit (insert, paste, duplicate) is not on the canvas yet
      // when the selection arrives. Ask again once it has rendered, so it scrolls into view.
      const id = next.selectedId
      if (id && id !== last.selectedId && next.layout !== last.layout) {
        for (const timer of reveal) window.clearTimeout(timer)
        // Twice: a large section may need its styles compiled before it has its full height.
        reveal = REVEAL_DELAYS_MS.map((delay) => window.setTimeout(() => runtime.postToCanvas({ type: 'scrollIntoView', id }), delay))
      }
      last = next
    })
    return () => {
      for (const timer of reveal) window.clearTimeout(timer)
      unsubscribe()
    }
  }, [runtime])

  const frameStyle = {
    width: frameWidth || '100%',
    height: stage.height ? stage.height / zoom : '100%',
    transform: zoom === 1 ? undefined : `scale(${zoom})`,
    '--be-zoom': zoom,
    '--be-inv': 1 / zoom,
    ...groundVariables(ground),
  } as CSSProperties
  const loading = !load.shown

  return (
    <section className="builder-editor__stage">
      {error && (
        <output className="builder-editor__canvas-error">
          {error}
          <button type="button" onClick={() => runtime.canvasError.set(null)}>
            Dismiss
          </button>
        </output>
      )}
      <div ref={viewportRef} className="builder-editor__viewport" data-scroll={scrolls || undefined} style={{ padding: STAGE_PADDING }}>
        <div
          ref={wrapRef}
          className="builder-editor__frame-wrap"
          data-device={fills ? 'fluid' : 'fixed'}
          style={{ width: frameWidth * zoom || '100%', height: stage.height || '100%' }}
        >
          <div
            ref={frameRef}
            className="builder-editor__frame"
            style={frameStyle}
            // While dragging, the iframe ignores the pointer, so forward the wheel to keep scrolling.
            onWheel={locked ? (e) => runtime.postToCanvas({ type: 'scrollBy', dx: e.deltaX, dy: e.deltaY }) : undefined}
          >
            {/* oxlint-disable-next-line react/iframe-missing-sandbox -- our own same-origin page; a sandbox needs allow-scripts + allow-same-origin, which cancels it */}
            <iframe
              ref={iframeRef}
              src={config.canvasPath}
              title="Canvas"
              className="builder-editor__iframe"
              data-loading={loading || undefined}
              style={{ pointerEvents: locked ? 'none' : undefined, colorScheme: groundScheme(ground) }}
            />
            {/* One element in both states: it fades out when the canvas shows the layout. */}
            <output className="builder-editor__canvas-loading" data-done={loading ? undefined : ''} aria-hidden={!loading}>
              <span className="builder-editor__canvas-loading-bar" />
              <span className="builder-editor__canvas-loading-text">Loading canvas</span>
            </output>
            <Overlay />
            <CommentLayer />
          </div>
          <FrameResize wrapRef={wrapRef} frameRef={frameRef} frameWidth={frameWidth} zoom={zoom} space={stage.width} />
          <EmptyStart />
        </div>
        <FollowFrame />
        <Notice />
      </div>
      <StatusBar frameWidth={frameWidth} zoom={zoom} fit={fit} zoomMode={zoomMode} fills={fills} onZoom={setZoomMode} />
    </section>
  )
}

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1]

/** Zoom out, the current zoom (click to fit), zoom in. A fluid canvas that fills the stage shows 100 %: no zoom there. */
function ZoomControl({
  zoom,
  fit,
  mode,
  fills,
  screen,
  onZoom,
}: {
  zoom: number
  fit: number
  mode: ZoomMode
  fills: boolean
  /** The screen size the canvas shows ("Desktop"), for the tooltip. */
  screen: string
  onZoom: (mode: ZoomMode) => void
}) {
  const percent = Math.round(zoom * 100)
  const smaller = fills ? undefined : ZOOM_STEPS.toReversed().find((step) => step < zoom - 0.005)
  const larger = fills ? undefined : ZOOM_STEPS.find((step) => step > zoom + 0.005)
  // A fixed zoom that equals the fit zoom goes back to "fit", so the frame follows the stage again.
  const pick = (step: number | undefined) => step !== undefined && onZoom(Math.abs(step - fit) < 0.005 ? 'fit' : step)
  const fitted = mode === 'fit'
  const tooltip = fills
    ? 'The canvas fills the free space at 100 %. Pick a device to zoom.'
    : fitted && zoom < 1
      ? `Shrunk to ${percent} % so the whole ${screen} layout fits. Zoom in to see it larger.`
      : fitted
        ? 'Zoom fits the free space'
        : 'Fit to the free space'
  return (
    <span className="builder-editor__zoom-control">
      <button
        type="button"
        className="builder-editor__icon-button builder-editor__icon-button--small"
        aria-label="Zoom out"
        data-tooltip="Zoom out"
        disabled={smaller === undefined}
        onClick={() => pick(smaller)}
      >
        <Icon name="minus" size={14} />
      </button>
      <button
        type="button"
        className="builder-editor__zoom"
        aria-pressed={fitted}
        aria-label={`Zoom ${percent}%. ${fitted ? 'Fits the free space.' : 'Click to fit the free space.'}`}
        data-tooltip={tooltip}
        data-tooltip-side="top"
        onClick={() => onZoom('fit')}
      >
        {fills ? '100%' : fitted ? `Fit · ${percent}%` : `${percent}%`}
      </button>
      <button
        type="button"
        className="builder-editor__icon-button builder-editor__icon-button--small"
        aria-label="Zoom in"
        data-tooltip="Zoom in"
        disabled={larger === undefined}
        onClick={() => pick(larger)}
      >
        <Icon name="plus" size={14} />
      </button>
    </span>
  )
}

/** Short feedback at the bottom of the stage ("Copied Heading"), or a warning about a conflict. */
function Notice() {
  const runtime = useRuntime()
  const notice = useValue(runtime.notice)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => runtime.notice.set(null), notice.tone === 'warning' ? WARNING_MS : NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice, runtime])
  if (!notice) return null
  const warning = notice.tone === 'warning'
  return (
    <output key={notice.at} className={`builder-editor__notice${warning ? ' builder-editor__notice--warning' : ''}`}>
      <Icon name={warning ? 'warning' : 'check'} size={14} /> {notice.text}
    </output>
  )
}

/**
 * The panel toggles at both ends; the selection path (clickable) on the left; zoom, animations and
 * the drag style on the right. The top bar names the width and the screen size the canvas shows.
 */
function StatusBar({
  frameWidth,
  zoom,
  fit,
  zoomMode,
  fills,
  onZoom,
}: {
  frameWidth: number
  zoom: number
  fit: number
  zoomMode: ZoomMode
  fills: boolean
  onZoom: (mode: ZoomMode) => void
}) {
  const runtime = useRuntime()
  // Renders when a block on the path changes, not on every edit elsewhere on the page.
  const path = useEditor(runtime.store, (s) => (s.selectedId ? ancestors(s.layout, s.selectedId) : NO_PATH), sameItems)
  const { tokens } = useStyleTokens(runtime.config.tokensEndpoint)
  const widths = useMemo(() => breakpointWidths(withFallback(tokens)), [tokens])
  const px = Math.round(frameWidth)
  // A deep block: the first item, "…" for the levels between, and the last two.
  const crumbs = collapsePath(path)
  const nameOf = (block: Block) => blockName(block, runtime.blockLabel(block.type))
  const crumb = (block: Block, separator: boolean) => (
    <span key={block.id} className="builder-editor__crumb-item">
      {separator && <Icon name="chevronRight" size={12} className="builder-editor__crumb-sep" />}
      <button
        type="button"
        className="builder-editor__crumb"
        aria-current={block.id === path[path.length - 1]?.id ? 'true' : undefined}
        onClick={() => runtime.store.select(block.id)}
        onPointerEnter={() => runtime.store.hover(block.id)}
        onPointerLeave={() => runtime.store.hover(null)}
      >
        <BlockIcon name={runtime.blockIcon(block.type)} size={14} />
        <span className="builder-editor__crumb-text">{nameOf(block)}</span>
      </button>
    </span>
  )

  return (
    <footer className="builder-editor__statusbar">
      <div className="builder-statusbar__side">
        <PanelToggle panel="left" />
        <nav className="builder-editor__breadcrumb" aria-label="Selection path">
          {path.length === 0 ? (
            <span className="builder-editor__crumb-empty">
              <Icon name="cursor" size={14} /> Nothing selected
            </span>
          ) : (
            <>
              {crumbs.head.map((block, i) => crumb(block, i > 0))}
              {crumbs.hidden.length > 0 && (
                <span className="builder-editor__crumb-item">
                  <Icon name="chevronRight" size={12} className="builder-editor__crumb-sep" />
                  <MenuButton
                    className="builder-editor__crumb builder-editor__crumb--more"
                    triggerLabel={`${crumbs.hidden.length} more levels`}
                    tooltip={`${crumbs.hidden.length} more levels`}
                    label="Levels in the path"
                    side="top"
                    items={() => crumbs.hidden.map((block) => ({ label: nameOf(block), icon: <BlockIcon name={runtime.blockIcon(block.type)} size={14} />, run: () => runtime.store.select(block.id) }))}
                  >
                    …
                  </MenuButton>
                </span>
              )}
              {crumbs.tail.map((block) => crumb(block, true))}
            </>
          )}
        </nav>
      </div>
      <div className="builder-statusbar__side builder-statusbar__side--end">
        {px > 0 && (
          <span className="builder-editor__frame-info">
            <ZoomControl zoom={zoom} fit={fit} mode={zoomMode} fills={fills} screen={BREAKPOINT_NAMES[breakpointAt(widths, px)]} onZoom={onZoom} />
            <PlayMotionToggle runtime={runtime} />
            <DragModeMenu runtime={runtime} />
          </span>
        )}
        <PanelToggle panel="right" />
      </div>
    </footer>
  )
}

/** "Play animations": the canvas plays block animations as visitors see them. Off: blocks at rest. */
function PlayMotionToggle({ runtime }: { runtime: Runtime }) {
  const store = playMotion(runtime)
  const on = useValue(store)
  return (
    <button
      type="button"
      className="builder-editor__icon-button builder-editor__icon-button--small"
      aria-pressed={on}
      aria-label="Play animations"
      data-tooltip={on ? 'Stop animations' : 'Play animations'}
      onClick={() => store.set(!on)}
    >
      <Icon name="motion" size={14} />
    </button>
  )
}

/**
 * Drag and drop style: the drop indicator or the smooth mode, and the drop outlines on or off.
 * The choices stay in this browser.
 */
function DragModeMenu({ runtime }: { runtime: Runtime }) {
  const mode = useDragModeSetting(runtime)
  const outlines = useDropOutlines(runtime)
  const reduced = prefersReducedMotion()
  const choose = (next: 'indicator' | 'smooth') => dragModeChoice(runtime).set(next)
  return (
    <MenuButton
      className="builder-editor__icon-button builder-editor__icon-button--small"
      // The tooltip says which style is on, so nobody has to open the menu to see it.
      triggerLabel={`Drag and drop style: ${mode === 'smooth' ? 'move blocks out of the way' : 'show a drop line'}`}
      tooltip={`Drag and drop: ${mode === 'smooth' ? 'blocks move out of the way' : 'a drop line shows'}`}
      label="Drag and drop style"
      side="top"
      align="end"
      footer={reduced ? 'Your system asks for less motion, so dragging shows the drop line.' : undefined}
      items={() => [
        { label: 'Show a drop line', icon: 'drag', checked: mode === 'indicator', run: () => choose('indicator') },
        { label: 'Move blocks out of the way', icon: 'layers', checked: mode === 'smooth', disabled: reduced, run: () => choose('smooth') },
        'separator',
        { label: 'Outline where blocks can drop', icon: 'grid', checked: outlines, run: () => dropOutlinesChoice(runtime).set(!outlines) },
      ]}
    >
      <Icon name="drag" size={14} />
    </MenuButton>
  )
}
