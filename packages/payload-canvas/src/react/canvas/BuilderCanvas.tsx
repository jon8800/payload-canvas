'use client'

// Runs inside the canvas iframe. It renders the layout it gets from the admin editor and reports
// block and slot rectangles, the pointer and editor shortcuts back. It holds no selection or drop logic.

import {
  collectClasses,
  createId,
  findBlock,
  joinListItem,
  TEXT_LIST_ITEM_BLOCK,
  type BlockDefinition,
  type Layout,
  type TemplateContext,
} from '../../core'
import type { TailwindPlugins } from '../../css'
import { uniqueBlocks } from '../../core/uniqueBlocks'
import { BUILDER_CSS_CLASS } from '../../css/marker'
import { withoutClassNames } from '../../classes/shared'
import {
  setPropPath,
  unwrap,
  type AdminToCanvas,
  type CanvasInit,
} from '../../protocol'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { defaultResolveLink, RenderLayout, type BlockComponents, type PageData, type ResolveLink } from '../index'
import { CanvasModeContext } from '../render/canvasMode'
import type { CanvasScope, CanvasServer } from '../render/canvasServerTypes'
import { LayoutOutlet, LayoutOutletContext, LayoutOutletPresence } from '../render/LayoutOutlet'
import { LAYOUT_ROOT_ATTRIBUTE, REGION_ATTRIBUTE } from '../render/regions'
import { revealBlock } from '../render/reveal'
import { blockElement, revealInCanvas } from './controls'
import { createCanvasDrag } from './drag'
import { EDITOR_CSS } from './editorCss'
import { forgetDoc } from './fetchDocs'
import { firstEditable, type EditableTarget } from './inline/dom'
import { FrameBoundary, FrameProblem, NO_OUTLET, NO_SERVER, regionData, requestFrame, type FrameView } from './frame'
import { readCanvasGround } from './ground'
import { createCanvasMapper } from './inline/mapper'
import { bindingFor, inlineKind, valueAtPath, withPropValue } from './inline/model'
import { startPlainSession, type InlineSession, type SessionOptions } from './inline/session'
import { listenToInput } from './input'
import { onlyPropsChanged } from './measure'
import { createCanvasMotion } from './motion'
import { resolveCanvasLayouts } from './resolveLayout'
import { send } from './send'
import { ServerBlocksContext } from './ServerBlock'
import { batchedServer } from './serverBatch'
import { createServerBlocks } from './serverBlocks'
import { withServerBlocks } from './serverComponents'
import { shareStructure } from './share'
import { ThumbnailCanvas } from './thumbnail/ThumbnailCanvas'
import { useCanvasCompiler } from './useCanvasCompiler'
import { useMeasuring } from './useMeasuring'

export type BuilderCanvasProps = {
  /**
   * The block definitions: the same list as the plugin config and the site's `RenderLayout`
   * (import it from a client-safe module, e.g. one that uses `payload-canvas/blocks`).
   * Default: the JSON-safe copy the admin sends. Read once, on the first render.
   */
  blocks?: BlockDefinition[]
  /** Block components that override or add to the defaults. Must match the site's components. */
  components?: BlockComponents
  /** Tailwind plugins by id, the same map the plugin config uses on the server. */
  plugins?: TailwindPlugins
  /** Link resolver. Must match the site's `RenderLayout` `resolveLink`. */
  resolveLink?: ResolveLink
  /**
   * The app's canvas server action (`createCanvasServer` from `payload-canvas/react/server`).
   * With it, blocks the canvas cannot render itself (server components that load data) render on
   * the server with the site's components, and blocks get the page data. Without it, those blocks
   * show a placeholder.
   */
  server?: CanvasServer
}

/** True when the element sits in the layout's own box inside the page frame. */
const inLayout = (el: Element) => el.closest(`[${LAYOUT_ROOT_ATTRIBUTE}]`) !== null

/**
 * The classes of the page frame's own blocks (`builder-css` elements outside the layout's box),
 * sorted and joined: the site parts a frame renders with `RenderLayout`.
 */
export function frameClassKey(root: ParentNode): string {
  const names = new Set<string>()
  for (const el of root.querySelectorAll(`.${BUILDER_CSS_CLASS}`)) {
    if (inLayout(el)) continue
    for (const name of el.classList) if (name !== BUILDER_CSS_CLASS) names.add(name)
  }
  return [...names].toSorted().join(' ')
}

/** The generated CSS tags of the page frame (outside the layout's box). */
export function frameStyles(root: ParentNode): HTMLStyleElement[] {
  return [...root.querySelectorAll<HTMLStyleElement>('style[data-builder-css]')].filter((style) => !inLayout(style))
}

/** Room kept above and below a block scrolled into view (the toolbar sits above it). */
const SCROLL_MARGIN = 48
/** The app's definitions plus the admin's for types the app lacks. `own` alone when nothing is missing. */
export function withAdminDefinitions(own: BlockDefinition[] | undefined, admin: BlockDefinition[] | undefined): BlockDefinition[] | undefined {
  if (!own) return admin
  if (!admin) return own
  const types = new Set(own.map((d) => d.type))
  const missing = admin.filter((d) => !types.has(d.type))
  return missing.length > 0 ? [...own, ...missing] : own
}

/**
 * A prop the canvas renders with a fixed value: while it is edited (so React never touches the
 * element the user types in), and after editing with the final value until the admin's layout
 * with that value comes back. `release` is the resolved layout at the end of editing: the freeze
 * stops counting once a newer one arrives.
 */
type Freeze = { id: string; key: string; value: unknown; release: Layout | null }

/** `region`: the session edits a region's field; `id` is empty and `path` is a document path. */
type ActiveSession = { session: string; id: string; path: string; inline: InlineSession; region?: string; start?: unknown }

/** Equal values of a text field: empty text, null and a missing value are one value. */
const sameText = (a: unknown, b: unknown) => JSON.stringify(a === '' || a === undefined ? null : a) === JSON.stringify(b === '' || b === undefined ? null : b)

/** The latest render's data, for event handlers and inline editing. `shown`: the layout on screen. */
type Latest = { layout: Layout | null; resolved: Layout | null; shown: Layout | null; definitions: BlockDefinition[] | undefined }

/** The block as the canvas shows it (bindings resolved). */
const shownBlockIn = (latest: Latest, id: string) => (latest.resolved ? findBlock(latest.resolved, id) : null)
const definitionIn = (latest: Latest, type: string) => latest.definitions?.find((d) => d.type === type)

/** How long Enter or Backspace in a list item waits for the admin's `inlineStart` (it may refuse the edit). */
const PROVISIONAL_START_MS = 500

/** How long a released freeze waits for the admin's layout at most. */
const RELEASE_MS = 1500

const subscribeNothing = () => () => {}
const canvasMode = () => (new URLSearchParams(window.location.search).get('mode') === 'thumbnail' ? 'thumbnail' : 'editor')

/**
 * The canvas iframe page. `?mode=thumbnail` turns it into the hidden renderer of the library's
 * section thumbnails; otherwise it is the editor's canvas.
 */
export function BuilderCanvas(props: BuilderCanvasProps) {
  // Null on the server and in the hydration render: the page reads its URL in the browser only.
  const mode = useSyncExternalStore(subscribeNothing, canvasMode, () => null)
  // `useCanvasMode()` in block components (and client components inside server blocks) reads it.
  if (mode === 'thumbnail') {
    return (
      <CanvasModeContext.Provider value="thumbnail">
        <ThumbnailCanvas {...props} />
      </CanvasModeContext.Provider>
    )
  }
  if (mode === 'editor') {
    return (
      <CanvasModeContext.Provider value="canvas">
        <EditorCanvas {...props} />
      </CanvasModeContext.Provider>
    )
  }
  return null
}

/** The scope the canvas server action renders for. `locale`: the editor's locale. */
export function canvasScope(init: CanvasInit | null, context: TemplateContext | null, locale: string | null = null): CanvasScope {
  const id = context?.doc.id
  return {
    document: init?.document ?? null,
    context: context && (typeof id === 'string' || typeof id === 'number') ? { collection: context.collection, id } : null,
    ...(locale ? { locale } : {}),
  }
}

function EditorCanvas({ blocks, components, plugins, resolveLink, server: appServer }: BuilderCanvasProps) {
  // Requests that wait for each other (the page data and the frame) go out as one call.
  const [server] = useState(() => (appServer ? batchedServer(appServer) : undefined))
  const [init, setInit] = useState<CanvasInit | null>(null)
  const [layout, setLayout] = useState<Layout | null>(null)
  // The document a template renders (the editor's sample document). Null on normal pages.
  const [context, setContext] = useState<TemplateContext | null>(null)
  // The editor's locale: related documents and server blocks load in it. Null: the default locale.
  const [locale, setLocale] = useState<string | null>(null)
  const [resolved, setResolved] = useState<Layout | null>(null)
  // The stored layout with its live saved sections put in, from the same resolve as `resolved`.
  // Server blocks are sent from it (a block inside a saved section is not in `layout`).
  const [withSections, setWithSections] = useState<Layout | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  // Read once, so a new array on every parent render does not reload the layout data.
  const [ownBlocks] = useState(() => blocks && uniqueBlocks(blocks))
  const selectedRef = useRef<string | null>(null)
  const [freeze, setFreeze] = useState<Freeze | null>(null)
  const activeRef = useRef<ActiveSession | null>(null)
  const startingRef = useRef(false)
  // An `inlineStart` for a block that is not rendered yet (a list item the admin just added).
  // `id: null`: Enter or Backspace in a list item asked the admin, whose `inlineStart` follows.
  const pendingStartRef = useRef<{ id: string | null; offset?: number; until: number } | null>(null)
  // Letters typed while that start waits (fast typing after Enter or Backspace in a list). They go
  // into the text once editing starts.
  const typedRef = useRef('')
  const latest = useRef<Latest>({ layout: null, resolved: null, shown: null, definitions: undefined })
  // The admin's layout the current `resolved` was made from. The drop animation waits for a new one.
  const resolvedFrom = useRef<Layout | null>(null)
  // Layouts from the admin are numbered as they arrive. `resolvedSeq` is the number of the layout
  // `resolved` shows; `shownSeq` the one on screen. An `inlineStart` waits until the screen shows the
  // newest layout: after a list item join, the admin sends the joined text just before it.
  const layoutRef = useRef<Layout | null>(null)
  const layoutSeq = useRef(0)
  const seqOf = useRef(new WeakMap<Layout, number>())
  const [resolvedSeq, setResolvedSeq] = useState(0)
  const shownSeq = useRef(0)
  // Blocks rendered on the server, through the app's canvas server action.
  const [serverBlocks] = useState(() =>
    server
      ? createServerBlocks(server, {
          label: (type) => definitionIn(latest.current, type)?.label ?? type,
          onError: (message) => send({ type: 'error', message }),
        })
      : null,
  )
  // Which elements show which props, for blocks without `editableText` / `editableImage` marks.
  const [mapper] = useState(() =>
    createCanvasMapper({
      root: () => rootRef.current,
      shown: () => latest.current.shown,
      stored: (id) => (latest.current.layout ? findBlock(latest.current.layout, id) : null),
      definition: (type) => definitionIn(latest.current, type),
      skip: (id) => !activeRef.current?.region && activeRef.current?.id === id,
      region: (name) => regionsRef.current.get(name) ?? null,
      skipRegion: (name) => activeRef.current?.region === name,
    }),
  )
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    // Development only: the mapping's cost, for performance checks.
    ;(window as Window & { __builderMapStats?: unknown }).__builderMapStats = mapper.stats
  }, [mapper])
  useEffect(() => () => mapper.dispose(), [mapper])
  // A document changed outside the layout (alt text): load the layout's documents again.
  const [docsVersion, setDocsVersion] = useState(0)
  // `undefined` while it loads. The canvas waits for it, so blocks never render without it.
  const [pageData, setPageData] = useState<PageData | null | undefined>(server ? undefined : null)
  const [serverVersion, setServerVersion] = useState(0)
  // The page frame (collections with `regions`). `frameVersion` asks for it again.
  const [frame, setFrame] = useState<FrameView>({ status: 'off' })
  const [frameVersion, setFrameVersion] = useState(0)
  const [outletCount, setOutletCount] = useState(0)
  const registerOutlet = useCallback(() => {
    setOutletCount((count) => count + 1)
    return () => setOutletCount((count) => count - 1)
  }, [])
  // A frame that arrived while a region was edited inline: it shows when editing ends.
  const pendingFrame = useRef<FrameView | null>(null)
  // Region text kept on screen after editing, until the frame with the new value replaces it.
  const keptRegions = useRef<Array<() => void>>([])
  const keptRegionValues = useRef(new Map<string, unknown>())
  const regionsRef = useRef(regionData(undefined, null))

  const { scheduleMeasure, followScroll, observeBlocks, observeInside } = useMeasuring(rootRef)

  // Smooth drag mode: blocks move out of the way, a lifted copy follows the pointer (see ./drag).
  const [drag] = useState(() =>
    createCanvasDrag({ root: () => rootRef.current, layout: () => resolvedFrom.current, onSettled: scheduleMeasure }),
  )

  /**
   * Ends inline editing: sends the last change, puts back the DOM React rendered and shows the
   * final value until the admin's layout with it arrives.
   */
  const stopInline = useCallback((sync = true) => {
    const active = activeRef.current
    if (!active) return
    activeRef.current = null
    const { session, id, path, inline } = active
    const connected = inline.element.isConnected
    if (active.region) {
      // The new value comes back in a new frame (the admin saves the field). Until then the edited
      // text stays on screen, so the old text never flashes.
      const region = active.region
      const { changed, value, restore } = inline.finish({ keep: sync && connected })
      const edited = !sameText(value, active.start)
      if (edited) keptRegionValues.current.set(JSON.stringify([region, path]), value)
      if (changed) send({ type: 'inlineChange', session, id: '', path, value, region })
      send({ type: 'inlineEnd', session, id: '', region })
      // Nothing changed: no save follows, so React's DOM comes back now.
      if (restore && !edited) restore()
      else if (restore) keptRegions.current.push(restore)
      // A frame requested before the edit ended still holds the old text. Keep the edited DOM
      // until the save requests a new frame, including when an older request is still in flight.
      const next = edited ? null : pendingFrame.current
      if (edited) frameRun.current++
      pendingFrame.current = null
      if (next) showFrameRef.current(next)
      return
    }
    const { changed, value } = inline.finish()
    if (changed) send({ type: 'inlineChange', session, id, path, value })
    send({ type: 'inlineEnd', session, id })
    if (!connected || !sync) {
      // The block was removed or re-rendered as another element (or the canvas unmounts).
      setFreeze(null)
      return
    }
    const stored = latest.current.layout ? findBlock(latest.current.layout, id) : null
    const final = setPropPath(stored?.props, path, value)
    const { resolved: current } = latest.current
    const shown = shownBlockIn(latest.current, id)?.props?.[final?.key ?? '']
    const settled = !final || JSON.stringify(shown) === JSON.stringify(final.value)
    // Synchronously, so the restored DOM never paints with the old text.
    flushSync(() => setFreeze(settled || !final ? null : { id, key: final.key, value: final.value, release: current }))
  }, [])

  /** Shows a new frame. Region text kept from editing goes back to React's DOM first, in the same task. */
  const showFrameRef = useRef((next: FrameView) => {
    // Re-entering a field captures its previous retained DOM. Restore those snapshots in reverse.
    for (const undo of keptRegions.current.splice(0).toReversed()) undo()
    keptRegionValues.current.clear()
    flushSync(() => setFrame(next))
  })

  /**
   * Starts inline editing of a region's text field. The value comes from the frame's values; the
   * admin saves it to the document when editing ends. No list keys and no bindings in regions.
   */
  const startRegionInline = useCallback(async (target: EditableTarget, point: { x: number; y: number } | null, offset?: number) => {
    const region = target.region
    const data = region ? regionsRef.current.get(region) : undefined
    if (!region || !data) return
    const { path, element } = target
    const key = JSON.stringify([region, path])
    const retained = keptRegionValues.current.has(key)
    const value = retained ? keptRegionValues.current.get(key) : valueAtPath(data.block.props, path)
    const kind = inlineKind(data.definition, path, value)
    if (!kind) return
    startingRef.current = true
    try {
      const session = createId()
      const options: SessionOptions = {
        point,
        offset,
        onChange: (next) => send({ type: 'inlineChange', session, id: '', path, value: next, region }),
        onExit: () => stopInline(),
        onFormat: (format) => send({ type: 'inlineFormat', session, format }),
        onLinkRequest: () => send({ type: 'inlineLink', session }),
      }
      let inline: InlineSession | null = null
      if (kind === 'rich') {
        const { startRichSession } = await import('./inline/rich')
        if (element.isConnected) inline = startRichSession(element, value, options)
        if (!inline && element.isConnected) send({ type: 'inlineRefused', id: '', path, reason: 'unsupported', region })
      } else {
        inline = startPlainSession(element, kind, options)
      }
      if (!inline) return
      activeRef.current = { session, id: '', path, inline, region, start: value }
      // A retained value is the exact prior edit. Other rich text uses the admin's unpopulated value.
      send({ type: 'inlineStart', session, id: '', path, kind, region, ...(kind === 'rich' && !retained ? {} : { base: value ?? null }) })
    } finally {
      startingRef.current = false
    }
    // `stopInline` is stable (no dependencies).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Starts inline editing of one text prop. `offset` (characters) or `point` (a double-click)
   * places the caret, else it goes to the end.
   */
  const startInline = useCallback(
    async (target: EditableTarget, point: { x: number; y: number } | null, offset?: number) => {
      if (activeRef.current || startingRef.current || !target.path) return
      if (target.region) {
        await startRegionInline(target, point, offset)
        return
      }
      const { blockId: id, path, element } = target
      const stored = latest.current.layout ? findBlock(latest.current.layout, id) : null
      const shown = shownBlockIn(latest.current, id)
      if (!stored || !shown) return
      const field = bindingFor(stored, path)
      if (field) {
        send({ type: 'inlineRefused', id, path, reason: 'bound', field })
        return
      }
      const value = valueAtPath(stored.props, path)
      const kind = inlineKind(definitionIn(latest.current, stored.type), path, value)
      if (!kind) return
      const key = path.split('.')[0]
      startingRef.current = true
      try {
        // Hold the prop still before the element becomes editable.
        flushSync(() => setFreeze({ id, key, value: shown.props?.[key], release: null }))
        const session = createId()
        const options: SessionOptions = {
          point,
          offset,
          onChange: (next) => send({ type: 'inlineChange', session, id, path, value: next }),
          onExit: () => stopInline(),
          onFormat: (format) => send({ type: 'inlineFormat', session, format }),
          onLinkRequest: () => send({ type: 'inlineLink', session }),
        }
        // List items: Enter adds the next item, Backspace at the start joins the item before.
        if (stored.type === TEXT_LIST_ITEM_BLOCK && path === 'text') {
          options.onSplit = (after) => {
            stopInline()
            pendingStartRef.current = { id: null, until: Date.now() + PROVISIONAL_START_MS }
            send({ type: 'inlineSplit', id, after })
          }
          options.onJoin = (current) => {
            const layoutNow = latest.current.layout
            if (!layoutNow || !joinListItem(layoutNow, id, current)) return false
            stopInline()
            pendingStartRef.current = { id: null, until: Date.now() + PROVISIONAL_START_MS }
            send({ type: 'inlineJoin', id, value: current })
            return true
          }
        }
        let inline: InlineSession | null = null
        if (kind === 'rich') {
          // Lexical loads only now, and only in the canvas.
          const { startRichSession } = await import('./inline/rich')
          if (element.isConnected) inline = startRichSession(element, value, options)
          if (!inline && element.isConnected) send({ type: 'inlineRefused', id, path, reason: 'unsupported' })
        } else {
          inline = startPlainSession(element, kind, options)
        }
        if (!inline) {
          setFreeze(null)
          return
        }
        activeRef.current = { session, id, path, inline }
        pendingStartRef.current = null
        send({ type: 'inlineStart', session, id, path, kind })
        const typed = typedRef.current
        typedRef.current = ''
        if (typed && kind !== 'rich') document.execCommand('insertText', false, typed)
      } finally {
        startingRef.current = false
      }
    },
    // `stopInline` is stable (no dependencies).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // In development, Next.js mounts its dev indicator (and error overlay) in every page, the canvas
  // iframe included. The admin page around the canvas already shows it, so hide the second copy.
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || window.parent === window) return
    const style = document.createElement('style')
    style.dataset.builderCanvas = 'hide-next-devtools'
    style.textContent = 'nextjs-portal { display: none !important; }'
    document.head.append(style)
    return () => style.remove()
  }, [])

  // Block animations: only while the editor's "Play animations" is on, or for one Preview.
  const [motion] = useState(() =>
    createCanvasMotion(
      (id) => (latest.current.layout ? (findBlock(latest.current.layout, id)?.motion ?? undefined) : undefined),
      () => scheduleMeasure(),
    ),
  )
  useEffect(() => () => motion.dispose(), [motion])

  // Messages, pointer, keys and the ready handshake.
  useEffect(() => {
    if (window.parent === window) return
    let hasInit = false
    let hasLayout = false
    // Either side may load first, so repeat `ready` until the init data and a layout arrive.
    const readyTimer = window.setInterval(() => send({ type: 'ready', load: performance.timeOrigin }), 250)
    const stopReady = () => {
      if (hasInit && hasLayout) window.clearInterval(readyTimer)
    }

    // Scrolls a block into view with room around it, so it never stops flush at the edge
    // (under the editor's floating toolbar). A block taller than the view shows its top.
    const scrollToBlock = (id: string) => {
      const el = blockElement(id)
      if (!el) return
      const rect = el.getBoundingClientRect()
      const view = window.innerHeight
      let delta = 0
      if (rect.top < SCROLL_MARGIN || rect.height > view - 2 * SCROLL_MARGIN) delta = rect.top - SCROLL_MARGIN
      else if (rect.bottom > view - SCROLL_MARGIN) delta = rect.bottom - (view - SCROLL_MARGIN)
      // Smooth, so a jump keeps its place on the page; instant with Reduce Motion.
      if (delta !== 0) window.scrollBy({ top: delta, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    }
    // Brings a selected block out of a closed item, another slide or tab first (see
    // `revealInCanvas`), then scrolls to it once the reveal has rendered (two frames: React's
    // update, then its layout).
    let revealFrame = 0
    const revealAndScroll = (id: string) => {
      const el = blockElement(id)
      if (!el) return
      revealInCanvas(el, input.justToggled)
      cancelAnimationFrame(revealFrame)
      revealFrame = requestAnimationFrame(() => {
        revealFrame = requestAnimationFrame(() => {
          revealFrame = 0
          scrollToBlock(id)
        })
      })
    }

    const input = listenToInput({
      editing: () => activeRef.current?.inline.element ?? null,
      // An editing start waits for its block (a new list item).
      typeAhead: (key) => {
        const pending = pendingStartRef.current
        if (!pending || activeRef.current || Date.now() > pending.until) return false
        if (key.length === 1) typedRef.current += key
        return true
      },
      mapper,
      startInline,
      stopInline,
      scheduleMeasure,
      followScroll,
      observeInside,
    })

    const onMessage = (event: MessageEvent) => {
      const message = unwrap<AdminToCanvas>(event, window.parent)
      if (!message) return
      switch (message.type) {
        case 'init':
          hasInit = true
          setInit(message.init)
          stopReady()
          return
        case 'layout': {
          hasLayout = true
          // Unchanged blocks keep their objects, so the memoized blocks skip them.
          const next = shareStructure(layoutRef.current, message.layout)
          const seq = ++layoutSeq.current
          layoutRef.current = next
          seqOf.current.set(next, seq)
          // The same layout again: React keeps the state, so nothing resolves it again.
          if (next === resolvedFrom.current) setResolvedSeq(seq)
          setLayout(next)
          stopReady()
          return
        }
        case 'selection':
          if (message.selectedId && message.selectedId !== selectedRef.current) revealAndScroll(message.selectedId)
          // Nothing selected any more (Escape): the reveal event from <html>, outside every block,
          // so open popups close.
          if (!message.selectedId && selectedRef.current) revealBlock(document.documentElement)
          selectedRef.current = message.selectedId
          return
        case 'scrollBy':
          window.scrollBy(message.dx, message.dy)
          return
        case 'scrollIntoView':
          revealAndScroll(message.id)
          return
        case 'context':
          setContext(message.context)
          return
        case 'locale':
          setLocale(message.locale)
          return
        case 'inlineStart': {
          if (message.region) {
            for (const el of document.querySelectorAll<HTMLElement>(`[${REGION_ATTRIBUTE}="${CSS.escape(message.region)}"]`)) {
              if (el.getClientRects().length === 0) continue
              mapper.ensure(el)
              const target = firstEditable(el)
              if (!target) continue
              void startInline(target, null, message.offset)
              break
            }
            return
          }
          // The screen must show the admin's newest layout first (a joined list item has new text).
          const current = shownSeq.current === layoutSeq.current
          const el = current ? document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(message.id)}"]`) : null
          if (el) mapper.ensure(el)
          const target = el ? firstEditable(el) : null
          if (target) void startInline(target, null, message.offset)
          // Not rendered yet (a list item the admin just added): start once it is.
          else pendingStartRef.current = { id: message.id, offset: message.offset, until: Date.now() + 2000 }
          return
        }
        case 'inlineStop':
          stopInline()
          return
        case 'inlineCommand':
          activeRef.current?.inline.command?.(message.command)
          return
        case 'docChanged':
          forgetDoc(message.collection, message.id)
          setDocsVersion((version) => version + 1)
          // Server blocks may show the document too (an image's alt text).
          serverBlocks?.refresh()
          // A media document of a region (its alt text) or the page itself changed.
          setFrameVersion((version) => version + 1)
          return
        case 'frameRefresh':
          setFrameVersion((version) => version + 1)
          return
        case 'dragStart':
          drag.start(message.drag)
          return
        case 'dragPreview':
          drag.preview(message.offsets)
          return
        case 'dragPointer':
          drag.pointer(message.x, message.y, message.inside)
          return
        case 'dragEnd':
          drag.end(message.drop, message.ids, message.placeholder, message.from)
          return
        case 'motionPlay':
          motion.play(message.on)
          return
        case 'motionPreview':
          motion.preview(message.id)
          break
        case 'motionScrub':
          motion.scrub(message.id, message.progress)
      }
    }
    window.addEventListener('message', onMessage)
    send({ type: 'ready', load: performance.timeOrigin })

    return () => {
      window.clearInterval(readyTimer)
      window.removeEventListener('message', onMessage)
      cancelAnimationFrame(revealFrame)
      input.stop()
      stopInline(false)
      drag.dispose()
    }
  }, [scheduleMeasure, followScroll, observeInside, startInline, stopInline, drag, motion, mapper, serverBlocks])

  const { compiler, classSheet, classNames, ready: cssReady } = useCanvasCompiler(init, plugins)

  // Bind the template to the sample document, load collection lists, then replace upload and
  // relationship IDs with documents. The newest layout wins.
  const resolveRun = useRef(0)
  // The app's definitions, plus the admin's for types the app does not list (a collection's own
  // blocks, such as the form builder's field blocks). The same list object while both stay.
  const definitions = useMemo(() => withAdminDefinitions(ownBlocks, init?.blocks), [ownBlocks, init?.blocks])
  const [linkResolver] = useState(() => resolveLink ?? defaultResolveLink)
  useEffect(() => {
    if (!layout || !init || !definitions) return
    const run = ++resolveRun.current
    resolveCanvasLayouts(layout, context, init.api, definitions, linkResolver, locale, init.relations, init.savedSections)
      .then(({ sections, resolved: next }) => {
        if (run !== resolveRun.current) return
        resolvedFrom.current = layout
        setWithSections(sections)
        setResolved((current) => shareStructure(current, next))
        setResolvedSeq(seqOf.current.get(layout) ?? 0)
      })
      .catch((error: unknown) => {
        if (run !== resolveRun.current) return
        resolvedFrom.current = layout
        setWithSections(layout)
        setResolved(layout)
        setResolvedSeq(seqOf.current.get(layout) ?? 0)
        send({ type: 'error', message: `Canvas data failed to load: ${String(error)}` })
      })
    // `docsVersion`: a document changed outside the layout, so load the documents again.
  }, [layout, init, definitions, context, linkResolver, locale, docsVersion])

  // Server blocks: the scope and the page data. A new locale renders them again.
  useEffect(() => {
    if (!serverBlocks || !init) return
    let cancelled = false
    serverBlocks.setScope(canvasScope(init, context, locale))
    setServerVersion((version) => version + 1)
    void serverBlocks.pageData().then((data) => {
      if (!cancelled) setPageData(data)
    })
    return () => {
      cancelled = true
    }
  }, [serverBlocks, init, context, locale])
  // The page frame: asked for when the document has regions, again for another scope (locale) and
  // after a region's field changed (`frameRefresh`). Without regions and the `frame` option nothing is asked for.
  const wantsFrame = Boolean(init?.regions?.length || init?.frame)
  const frameScope = useMemo(() => (init ? canvasScope(init, context, locale) : null), [init, context, locale])
  const frameRun = useRef(0)
  useEffect(() => {
    if (!wantsFrame || !frameScope) {
      setFrame({ status: 'off' })
      return
    }
    if (!server) {
      setFrame({ status: 'error', error: NO_SERVER })
      send({ type: 'error', message: NO_SERVER })
      return
    }
    const run = ++frameRun.current
    setFrame((current) => (current.status === 'ready' || current.status === 'error' ? current : { status: 'loading' }))
    void requestFrame(server, frameScope).then((next) => {
      if (run !== frameRun.current) return
      if (next.status === 'error') send({ type: 'error', message: next.error })
      // A region edited inline keeps its DOM until editing ends.
      if (activeRef.current?.region) pendingFrame.current = next
      else showFrameRef.current(next)
    })
  }, [wantsFrame, frameScope, server, frameVersion])
  // Back in this tab: ask for the frame again, so a header or footer part saved in another tab shows.
  useEffect(() => {
    if (!wantsFrame) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') setFrameVersion((version) => version + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [wantsFrame])
  const frameValues = frame.status === 'ready' ? frame.values : null
  const regions = useMemo(() => regionData(init?.regions, frameValues), [init?.regions, frameValues])
  useLayoutEffect(() => {
    regionsRef.current = regions
    mapper.schedule()
  }, [regions, mapper])

  // The stored layout server blocks are sent from, with the blocks of live saved sections (from
  // the resolve on screen). A prop being edited inline keeps its value from the start of editing
  // (as on screen), so the block around it asks again only once editing ends.
  const editing = freeze && freeze.release === null ? freeze : null
  const serverSource = withSections ?? layout
  const serverLayout = useMemo(
    () => (serverSource && editing ? withPropValue(serverSource, editing.id, editing.key, editing.value) : serverSource),
    [serverSource, editing],
  )
  const serverContext = useMemo(
    () => (serverBlocks ? { store: serverBlocks, layout: serverLayout, version: serverVersion } : null),
    [serverBlocks, serverLayout, serverVersion],
  )
  const canvasComponents = useMemo(
    () => withServerBlocks(components, definitions, Boolean(serverBlocks)),
    [components, definitions, serverBlocks],
  )

  // One compile per distinct class set (about 4 ms). `null` until a layout is resolved.
  // Block definitions add the classes their components use (`BlockDefinition.classes`).
  // The page frame's own blocks (the site's header and footer parts) join the compile, so one
  // sheet holds every class in Tailwind's order (as `compilePageCss` does on the site).
  const [frameClasses, setFrameClasses] = useState('')
  const classKey = useMemo(() => {
    if (!resolved) return null
    const own = collectClasses(resolved, definitions)
    return withoutClassNames(frameClasses ? [...own, ...frameClasses.split(' ')] : own, classNames).join(' ')
  }, [resolved, definitions, classNames, frameClasses])
  const css = useMemo(() => {
    if (compiler.status !== 'ready' || classKey === null) return ''
    return compiler.compiler.build(classKey ? classKey.split(' ') : [])
  }, [compiler, classKey])

  // The edited prop keeps its value from the start of editing (see `Freeze`).
  const shown = useMemo(() => {
    const active = freeze && (freeze.release === null || freeze.release === resolved)
    return resolved && freeze && active ? withPropValue(resolved, freeze.id, freeze.key, freeze.value) : resolved
  }, [resolved, freeze])

  useLayoutEffect(() => {
    latest.current = { layout, resolved, shown, definitions }
    // Map the blocks that changed (next frame, so typing never waits for it).
    mapper.schedule()
    shownSeq.current = resolvedSeq
    // The edited element left the page (a collaborator deleted the block): end the session.
    if (activeRef.current && !activeRef.current.inline.element.isConnected) stopInline(false)
    // A pending `inlineStart` starts once its block has rendered.
    const pending = pendingStartRef.current
    if (!pending) return
    if (Date.now() > pending.until) {
      pendingStartRef.current = null
      typedRef.current = ''
      return
    }
    if (!pending.id || resolvedSeq !== layoutSeq.current) return
    const el = document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(pending.id)}"]`)
    if (el) mapper.ensure(el)
    const target = el ? firstEditable(el) : null
    if (!target) return
    pendingStartRef.current = null
    // After this commit: starting flushes a render, which React refuses inside a layout effect.
    queueMicrotask(() => void startInline(target, null, pending.offset))
  })

  // A released freeze ends with the next layout from the admin (see `shown`), or after RELEASE_MS.
  useEffect(() => {
    if (!freeze?.release) return
    const timer = window.setTimeout(() => setFreeze((current) => (current === freeze ? null : current)), RELEASE_MS)
    return () => window.clearTimeout(timer)
  }, [freeze])

  // With a frame (regions or the `frame` option) the first frame is awaited too (also in the render
  // before its request starts), so nothing moves when it arrives.
  const frameLoading = wantsFrame && (frame.status === 'loading' || frame.status === 'off')
  const visible = shown && cssReady && pageData !== undefined && !frameLoading

  // The first render with the layout since the canvas loaded: the editor ends its loading state
  // and keeps the page's colors for the next load. After the commit, so the layout is on the page.
  const painted = useRef(false)
  useEffect(() => {
    if (!visible || painted.current || window.parent === window) return
    painted.current = true
    send({ type: 'painted', ground: readCanvasGround(document) })
  }, [visible])

  // After the rendered blocks change, and after a server block shows new content.
  const lastRendered = useRef<{ visible: unknown; shown: Layout | null; css: unknown; frame: FrameView } | null>(null)
  useLayoutEffect(() => {
    const last = lastRendered.current
    lastRendered.current = { visible, shown, css, frame }
    const contentOnly =
      last?.shown && shown && last.visible === visible && last.css === css && last.frame === frame && onlyPropsChanged(last.shown.blocks, shown.blocks)
    observeBlocks(Boolean(contentOnly))
  }, [visible, shown, css, observeBlocks, frame])

  // The frame's own generated CSS (a site part's `BuilderStyle`) is switched off once the canvas
  // compile holds its classes: two sheets would undo each other's breakpoints (a page's `hidden`
  // after a header's `md:flex`). Runs after the frame's style tags switch themselves on.
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || !visible || frame.status !== 'ready' || !frame.node) {
      setFrameClasses('')
      return
    }
    const next = frameClassKey(root)
    setFrameClasses((current) => (current === next ? current : next))
    if (compiler.status !== 'ready') return
    for (const style of frameStyles(root)) style.media = 'not all'
  }, [visible, frame, compiler.status, css])

  // A frame that never renders `layout`: the canvas shows the layout under it, and says so.
  const outletMissing = Boolean(visible && frame.status === 'ready' && frame.node && outletCount === 0)
  useEffect(() => {
    if (outletMissing && !rootRef.current?.querySelector(`[${LAYOUT_ROOT_ATTRIBUTE}]:not([data-builder-outlet-fallback])`)) {
      send({ type: 'error', message: NO_OUTLET })
    }
  }, [outletMissing])
  useEffect(() => {
    if (!serverBlocks) return
    serverBlocks.onRendered = () => observeBlocks()
    return () => {
      serverBlocks.onRendered = null
    }
  }, [serverBlocks, observeBlocks])

  // A drop in the smooth drag mode animates once its layout is on screen, before the browser paints.
  useLayoutEffect(() => drag.rendered(resolvedFrom.current), [shown, drag])

  // A render for another reason (a new layout still loading its data) reuses the element.
  const rendered = useMemo(
    () =>
      visible ? (
        <RenderLayout
          layout={shown}
          blocks={definitions}
          components={canvasComponents}
          css={css}
          mode="canvas"
          resolveLink={resolveLink}
          context={context}
          pageData={pageData}
          relations={init?.relations}
        />
      ) : null,
    [visible, shown, definitions, canvasComponents, css, resolveLink, context, pageData, init?.relations],
  )

  const layoutContent = (
    <>
      {/* The editor draws the empty-page start screen over this space. */}
      {visible && shown.blocks.length === 0 && <div data-builder-empty-page="" />}
      <ServerBlocksContext.Provider value={serverContext}>{rendered}</ServerBlocksContext.Provider>
    </>
  )
  let page: ReactNode = layoutContent
  if (frame.status !== 'off' && visible) {
    // The layout's own box, as the canvas root gave it before: the frame's outlet renders it.
    const outlet = <div {...{ [LAYOUT_ROOT_ATTRIBUTE]: '' }}>{layoutContent}</div>
    if (frame.status === 'error') {
      page = (
        <>
          <FrameProblem text={frame.error} />
          {outlet}
        </>
      )
    } else if (frame.status === 'ready' && frame.node) {
      page = (
        <LayoutOutletContext.Provider value={layoutContent}>
          <LayoutOutletPresence.Provider value={registerOutlet}>
            <FrameBoundary
              resetKey={frame.node}
              renderError={(error) => (
                <>
                  <FrameProblem text={error} />
                  <LayoutOutlet />
                </>
              )}
            >
              {frame.node}
            </FrameBoundary>
          </LayoutOutletPresence.Provider>
          {outletMissing && (
            <>
              <FrameProblem text={NO_OUTLET} />
              <div {...{ [LAYOUT_ROOT_ATTRIBUTE]: '' }} data-builder-outlet-fallback="">
                {layoutContent}
              </div>
            </>
          )}
        </LayoutOutletContext.Provider>
      )
    } else {
      page = outlet
    }
  }

  return (
    <>
      <style data-builder-editor-css="">{EDITOR_CSS}</style>
      {/* After the site's CSS and the theme (head), before the layout's CSS (in the root): a class
          beats a code `@utility` with its name, and a block's own classes beat its class. */}
      {classSheet?.css ? <style data-builder-classes="">{classSheet.css}</style> : null}
      <div ref={rootRef} data-builder-root="">
        {page}
      </div>
    </>
  )
}
