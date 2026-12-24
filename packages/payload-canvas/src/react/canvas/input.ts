// What people do on the canvas: the pointer, clicks, keys, dropped files and scrolling. In the editor
// a page does not act (no links, no forms); every action goes to the editor as a message, except
// the ones that end or start inline editing.

import { keyAction, type CanvasImageTarget, type PointerKind } from '../../protocol'
import { controlAt, onBackdrop, summaryOwner } from './controls'
import { editableAt, type EditableTarget } from './inline/dom'
import { ownerOf, type CanvasMapper } from './inline/mapper'
import { send } from './send'

/**
 * A click on a summary that edits in place opens or closes its item this long after the click,
 * unless a double-click (which edits the text) follows. Other summary clicks act at once.
 */
const SUMMARY_TOGGLE_DELAY_MS = 260

// `control`: the pointer is over a canvas control (a carousel arrow): no hover, no "+".
const sendPointer = (kind: PointerKind, x: number, y: number, control = false) =>
  send({ type: 'pointer', kind, x, y, ...(control ? { control: true } : {}) })
// A canvas control, or the backdrop of an open popup: it acts as on the site.
const isControl = (target: EventTarget | null, x: number, y: number) => Boolean(controlAt(target)) || onBackdrop(target, x, y)
// A file dragged over the canvas: an image under it shows "drop to replace". Dropping anywhere
// else does nothing (the browser would open the file in the canvas).
const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'))
const block = (e: Event) => e.preventDefault()

export type CanvasInputOptions = {
  /** The element whose text is edited now. */
  editing: () => Element | null
  /** Takes a key typed while an editing start waits for its block. False: nothing waits. */
  typeAhead: (key: string) => boolean
  mapper: Pick<CanvasMapper, 'ensure' | 'imageTarget' | 'invalidate'>
  startInline: (target: EditableTarget, point: { x: number; y: number }) => Promise<void>
  stopInline: () => void
  scheduleMeasure: () => void
  /** `page`: the page itself scrolled, not an element in it. */
  followScroll: (page: boolean) => void
  observeInside: (element: Element) => void
}

export function listenToInput(options: CanvasInputOptions) {
  const { editing, typeAhead, mapper, startInline, stopInline, scheduleMeasure, followScroll, observeInside } = options
  let lastPointer: { x: number; y: number } | null = null

  // The item a summary click just toggled: the selection that the same click makes (the
  // disclosure) must not open it again.
  let toggled: { details: HTMLDetailsElement; at: number } | null = null
  const justToggled = (details: HTMLDetailsElement) => toggled?.details === details && Date.now() - toggled.at < 300
  const isEditing = (target: EventTarget | null) => target instanceof Node && Boolean(editing()?.contains(target))

  // Images: the upload props under the pointer. Sent only when they change.
  let lastImage = ''
  let imageFrame = 0
  // No image under the backdrop of an open popup: the page behind it is out of reach.
  const imageAt = (x: number, y: number) =>
    editing() || onBackdrop(document.elementFromPoint(x, y), x, y) ? null : mapper.imageTarget(x, y)
  const sendImageHover = (target: CanvasImageTarget | null, dropping = false) => {
    const key = target ? JSON.stringify([target, dropping]) : ''
    if (key === lastImage) return
    lastImage = key
    send({ type: 'imageHover', target, ...(dropping ? { dropping } : {}) })
  }
  const scheduleImageHover = () => {
    if (imageFrame) return
    imageFrame = requestAnimationFrame(() => {
      imageFrame = 0
      sendImageHover(lastPointer ? imageAt(lastPointer.x, lastPointer.y) : null)
    })
  }

  // Double-click on text: edit it in place. On an image: the editor opens the media popover.
  const onDoubleClick = (e: MouseEvent) => {
    if (isEditing(e.target) || !(e.target instanceof Element)) return
    const ownerEl = ownerOf(e.target)?.element
    if (ownerEl) mapper.ensure(ownerEl)
    const target = editableAt(e.target)
    if (target) {
      e.preventDefault()
      void startInline(target, { x: e.clientX, y: e.clientY })
      return
    }
    const image = imageAt(e.clientX, e.clientY)
    if (!image) return
    e.preventDefault()
    send({ type: 'imageEdit', target: image })
  }

  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    const target = imageAt(e.clientX, e.clientY)
    if (e.dataTransfer) e.dataTransfer.dropEffect = target ? 'copy' : 'none'
    sendImageHover(target, Boolean(target))
  }
  const onDragLeave = (e: DragEvent) => {
    if (hasFiles(e) && !e.relatedTarget) sendImageHover(null)
  }
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    const target = imageAt(e.clientX, e.clientY)
    sendImageHover(null)
    const file = e.dataTransfer?.files[0]
    if (target && file) send({ type: 'imageDrop', target, file })
  }
  // A press anywhere else ends editing (the click then selects as usual). Every press also
  // tells the editor, which closes its open menus (iframe events never reach the admin).
  const onPointerDown = (e: PointerEvent) => {
    send({ type: 'pointerDown' })
    if (editing() && !isEditing(e.target)) stopInline()
  }
  // A right-click on a block opens the editor's block menu instead of the browser's. Text being
  // edited keeps the browser's menu (spelling, copy). `defaultPrevented`: the editor's shortcut
  // handler already opened the menu from the keyboard (ContextMenu key, Shift+F10).
  const onContextMenu = (e: MouseEvent) => {
    if (e.defaultPrevented || isEditing(e.target)) return
    if (!(e.target instanceof Element) || !e.target.closest('[data-block-id]')) return
    if (onBackdrop(e.target, e.clientX, e.clientY)) return
    e.preventDefault()
    send({ type: 'contextMenu', x: e.clientX, y: e.clientY })
  }
  // The page or an element in it scrolled (a carousel sends `scroll` from its viewport too).
  const onScroll = (e: Event) => {
    followScroll(e.target === document)
    // The block under a still pointer changes when the page scrolls.
    if (lastPointer) sendPointer('move', lastPointer.x, lastPointer.y, isControl(document.elementFromPoint(lastPointer.x, lastPointer.y), lastPointer.x, lastPointer.y))
    scheduleImageHover()
  }
  // One pointer message per animation frame, with the latest position: the editor hit-tests
  // every block on each one, and a large page has hundreds.
  let pointerFrame = 0
  let pointerEvent: PointerEvent | null = null
  const flushPointer = () => {
    pointerFrame = 0
    const e = pointerEvent
    pointerEvent = null
    if (!e) return
    sendPointer('move', e.clientX, e.clientY, isControl(e.target, e.clientX, e.clientY))
    scheduleImageHover()
  }
  const onPointerMove = (e: PointerEvent) => {
    lastPointer = { x: e.clientX, y: e.clientY }
    pointerEvent = e
    if (!pointerFrame) pointerFrame = requestAnimationFrame(flushPointer)
  }
  const onPointerLeave = () => {
    cancelAnimationFrame(pointerFrame)
    pointerFrame = 0
    pointerEvent = null
    lastPointer = null
    sendPointer('leave', 0, 0)
    sendImageHover(null)
  }
  // A popup or a `<details>` opened or closed (`toggle` does not bubble: captured). An open popup
  // changes no size on the page, so measure here, and watch the blocks that now show.
  const onToggle = (e: Event) => {
    if (e.target instanceof Element) observeInside(e.target)
  }
  // Another canvas width: other elements may show (responsive copies), so map again.
  const onResize = () => {
    scheduleMeasure()
    mapper.invalidate()
  }
  // A click on a summary opens or closes its item, as on the site, and selects as usual. On text
  // that a double-click edits, it waits: the double-click edits the text and toggles nothing.
  let summaryTimer = 0
  const toggleSummary = (e: MouseEvent) => {
    const details = summaryOwner(e.target)
    if (!details || isEditing(e.target)) return
    window.clearTimeout(summaryTimer)
    if (e.detail > 1) return
    const toggle = () => {
      details.open = !details.open
      toggled = { details, at: Date.now() }
    }
    const ownerEl = e.target instanceof Element ? ownerOf(e.target)?.element : null
    if (ownerEl) mapper.ensure(ownerEl)
    if (e.target instanceof Element && editableAt(e.target)) summaryTimer = window.setTimeout(toggle, SUMMARY_TOGGLE_DELAY_MS)
    else toggle()
  }
  // Edit mode: links, buttons and forms inside blocks must not act. Canvas controls (a
  // carousel's arrows, a popup's backdrop) act as on the site and select nothing.
  const onClick = (e: MouseEvent) => {
    if (isControl(e.target, e.clientX, e.clientY) && !isEditing(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const add = e.shiftKey || e.ctrlKey || e.metaKey
    if (!add) toggleSummary(e)
    send({ type: 'pointer', kind: 'click', x: e.clientX, y: e.clientY, ...(add ? { add } : {}) })
  }
  // While an editing start waits for its block (a new list item), letters are kept for it, and
  // keys that would act on the block (Backspace deletes it) do nothing.
  const onPendingKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key.length > 1 && !['Backspace', 'Delete', 'Enter'].includes(e.key)) return
    if (typeAhead(e.key)) e.preventDefault()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // Keys typed into an edited text belong to the text (Backspace deletes a letter, not the block).
    if (e.defaultPrevented || isEditing(e.target)) return
    const key = keyAction(e)
    if (!key) return
    e.preventDefault()
    send({ type: 'key', key })
  }

  // Capture: element scrolls (a scrolling list, a carousel) do not bubble.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('resize', onResize)
  document.addEventListener('toggle', onToggle, true)
  document.addEventListener('pointermove', onPointerMove)
  document.documentElement.addEventListener('pointerleave', onPointerLeave)
  document.addEventListener('click', onClick, true)
  document.addEventListener('auxclick', block, true)
  document.addEventListener('submit', block, true)
  document.addEventListener('keydown', onPendingKey, true)
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('dblclick', onDoubleClick)
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('dragover', onDragOver)
  document.addEventListener('dragleave', onDragLeave)
  document.addEventListener('drop', onDrop)

  return {
    justToggled,
    stop() {
      cancelAnimationFrame(imageFrame)
      cancelAnimationFrame(pointerFrame)
      window.clearTimeout(summaryTimer)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
      document.removeEventListener('toggle', onToggle, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', block, true)
      document.removeEventListener('submit', block, true)
      document.removeEventListener('keydown', onPendingKey, true)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('dblclick', onDoubleClick)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragleave', onDragLeave)
      document.removeEventListener('drop', onDrop)
      document.removeEventListener('scroll', onScroll, { capture: true })
    },
  }
}
