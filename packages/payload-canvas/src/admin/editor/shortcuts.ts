'use client'

// Keyboard shortcuts. The admin document handles all of them. In the canvas iframe, the canvas
// script already forwards undo, redo, delete and escape; this module adds the rest there.

import { keyAction, type KeyAction } from '../../protocol'
import { findLocation } from '../../core'
import { CONTENT_MODE_MESSAGE } from '../../core/contentMode'
import { contentModeAllows } from './contentMode'
import {
  copySelection,
  copyStyles,
  duplicateSelection,
  groupSelection,
  moveSelectionBy,
  parseClipboard,
  pasteBlocks,
  pasteStyles,
  removeSelection,
  selectionOf,
  storedClipboard,
  toggleSelectionHidden,
  ungroupBlock,
} from './actions'
import { startInlineEditing, startRegionEditing } from './inline'
import { leftTabForDigit, selectLeftTab, type LeftTab } from './layout/leftTabs'
import { panelsKeyCaps } from './layout/collapse'
import { BLOCK_KEYS, isMac, keyCaps } from './menu/keys'
import { openSelectionMenu, requestRename } from './menu/requests'
import type { Runtime } from './runtime'
import { publishPage } from './checks/state'
import { allSelected, siblingIds } from './selection'
import { publishState } from './topbar/document'

export type EditorAction =
  | KeyAction
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'help'
  | 'assistant'
  | 'hide'
  | 'moveUp'
  | 'moveDown'
  | 'parent'
  | 'editText'
  | 'publish'
  | 'copyStyles'
  | 'pasteStyles'
  /** Opens the selected block's menu: the ContextMenu key or Shift+F10. */
  | 'menu'
  | 'rename'
  /** Ctrl/⌘+A: every block next to the selected one, else the page's sections. */
  | 'selectAll'
  /** Ctrl/⌘+G: the selected blocks go into a new Stack. With Shift: the container goes, its blocks stay. */
  | 'group'
  | 'ungroup'
  /** C: comment mode on or off. */
  | 'comments'
  /** Alt+1, Alt+2, Alt+3: the left panel's Layers, Blocks or Sections tab. */
  | `panel:${LeftTab}`

/**
 * Elements where editor shortcuts must not fire: text inputs, editable text (also text edited
 * on the canvas, which is `plaintext-only`), and Payload's modals and drawers.
 */
export const SHORTCUT_EXCLUDED =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="listbox"], [role="menu"], [popover], .drawer, .payload__modal-item, .rs__control'

/** An open menu or popover (not a tooltip). Escape closes it first, and the selection stays. */
const OPEN_MENU = ':popover-open:not(.builder-tooltip), .builder-menu[data-open]'

/**
 * Ctrl+Alt+<letter> (⌘⌥ on a Mac): Publish (P), copy styles (C), paste styles (V). Ctrl/⌘+Shift+P
 * is taken (a private window in Firefox), Ctrl/⌘+P prints, Ctrl+Shift+C opens the developer tools.
 * On a Mac, Option changes `key` (⌥P types "π"), and some Windows layouts treat Ctrl+Alt as AltGr,
 * so a non-letter `key` falls back to the physical key.
 */
function isModAltKey(e: KeyboardEvent, letter: string, wanted: string): boolean {
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return false
  return letter === wanted || (!/^[a-z]$/.test(letter) && e.code === `Key${wanted.toUpperCase()}`)
}

export function editorAction(e: KeyboardEvent): EditorAction | null {
  const key = keyAction(e)
  if (key) return key
  const mod = e.ctrlKey || e.metaKey
  const letter = e.key.toLowerCase()
  if (isModAltKey(e, letter, 'p')) return 'publish'
  if (isModAltKey(e, letter, 'c')) return 'copyStyles'
  if (isModAltKey(e, letter, 'v')) return 'pasteStyles'
  if (!mod && !e.altKey && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return 'menu'
  if (!mod && !e.altKey && !e.shiftKey && e.key === 'F2') return 'rename'
  if (mod && !e.shiftKey && !e.altKey) {
    if (letter === 'c') return 'copy'
    if (letter === 'x') return 'cut'
    if (letter === 'v') return 'paste'
    if (letter === 'd') return 'duplicate'
    if (letter === 'i') return 'assistant'
    if (letter === 'a') return 'selectAll'
    if (letter === 'g') return 'group'
  }
  if (mod && e.shiftKey && !e.altKey && letter === 'h') return 'hide'
  if (mod && e.shiftKey && !e.altKey && letter === 'g') return 'ungroup'
  if (e.altKey && !mod && !e.shiftKey) {
    if (e.key === 'ArrowUp') return 'moveUp'
    if (e.key === 'ArrowDown') return 'moveDown'
    // The physical key: on a Mac, Option changes `key` (⌥1 types "¡"); AZERTY needs Shift for digits.
    const tab = /^Digit\d$/.test(e.code) ? leftTabForDigit(e.code.slice(5)) : null
    if (tab) return `panel:${tab}`
  }
  if (e.shiftKey && !mod && !e.altKey && e.key === 'Enter') return 'parent'
  if (!e.shiftKey && !mod && !e.altKey && e.key === 'Enter') return 'editText'
  if (!mod && !e.altKey && e.key === '?') return 'help'
  if (!mod && !e.altKey && !e.shiftKey && letter === 'c') return 'comments'
  return null
}

/** The Publish shortcut: key caps, the text for a tooltip ("Ctrl+Alt+P", "⌘⌥P") and `aria-keyshortcuts`. */
export function publishShortcut(): { keys: string[]; text: string; aria: string } {
  return isMac()
    ? { keys: ['⌘', '⌥', 'P'], text: '⌘⌥P', aria: 'Meta+Alt+P' }
    : { keys: ['Ctrl', 'Alt', 'P'], text: 'Ctrl+Alt+P', aria: 'Control+Alt+P' }
}

/** The user guide, linked from the shortcut help and the inspector's empty state. */
export const GUIDE_URL = 'https://github.com/jon8800/payload-canvas/blob/main/docs/guide/editor.md'

export type ShortcutId =
  | 'sidePanels'
  | 'select'
  | 'expand'
  | 'parent'
  | 'clear'
  | 'editText'
  | 'rename'
  | 'move'
  | 'hide'
  | 'menu'
  | 'delete'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'copyStyles'
  | 'pasteStyles'
  | 'panels'
  | 'assistant'
  | 'publish'
  | 'help'
  | 'comments'
  | 'selectMore'
  | 'selectRange'
  | 'selectAll'
  | 'group'
  | 'ungroup'

export type Shortcut = {
  id: ShortcutId
  keys: string[]
  label: string
  /** A short label for the inspector's tips. */
  short?: string
}

export type ShortcutGroup = { title: string; items: Shortcut[] }

export type ShortcutOptions = {
  /** The AI assistant shortcut. */
  ai?: boolean
  /** The Publish shortcut (collections with drafts). */
  publish?: boolean
  /** Comment mode. */
  comments?: boolean
}

/**
 * The shortcut help in groups, with the platform's modifier key. Each key is listed once; the
 * options add the shortcuts of features this editor has.
 */
export function shortcutGroups({ ai = false, publish = false, comments = false }: ShortcutOptions = {}): ShortcutGroup[] {
  const mod = isMac() ? '⌘' : 'Ctrl'
  const alt = isMac() ? '⌥' : 'Alt'
  const groups: ShortcutGroup[] = [
    {
      title: 'Select',
      items: [
        { id: 'select', keys: ['↑', '↓'], label: 'Previous or next block in Layers' },
        { id: 'expand', keys: ['←', '→'], label: 'Collapse or expand in Layers' },
        { id: 'parent', keys: ['Shift', 'Enter'], label: 'Select the parent block' },
        { id: 'selectMore', keys: ['Shift', 'Click'], label: 'Add a block to the selection, or take it out' },
        { id: 'selectRange', keys: ['Shift', '↑', '↓'], label: 'Select more blocks in Layers' },
        { id: 'selectAll', keys: [mod, 'A'], label: 'Select every block at this level' },
        { id: 'clear', keys: ['Esc'], label: 'Clear the selection' },
      ],
    },
    {
      title: 'Edit',
      items: [
        // On the canvas Enter edits the text in place; in Layers it opens the block's first field.
        { id: 'editText', keys: ['Enter'], label: 'Edit the text (or double-click the block)' },
        { id: 'rename', keys: ['F2'], label: 'Rename block' },
        { id: 'move', keys: [alt, '↑', '↓'], label: 'Move block up or down' },
        { id: 'group', keys: keyCaps(BLOCK_KEYS.group), label: 'Group the selected blocks in a Stack' },
        { id: 'ungroup', keys: keyCaps(BLOCK_KEYS.ungroup), label: 'Remove the box, keep its blocks' },
        { id: 'hide', keys: [mod, 'Shift', 'H'], label: 'Hide or show on the site' },
        { id: 'menu', keys: ['Shift', 'F10'], label: 'Block menu (or right-click the block)' },
        { id: 'delete', keys: ['Delete'], label: 'Delete block' },
        { id: 'undo', keys: [mod, 'Z'], label: 'Undo', short: 'Undo' },
        { id: 'redo', keys: [mod, 'Shift', 'Z'], label: 'Redo' },
      ],
    },
    {
      title: 'Copy and paste',
      items: [
        { id: 'copy', keys: [mod, 'C'], label: 'Copy block', short: 'Copy block' },
        { id: 'cut', keys: [mod, 'X'], label: 'Cut block' },
        { id: 'paste', keys: [mod, 'V'], label: 'Paste inside or after the selection', short: 'Paste' },
        { id: 'duplicate', keys: [mod, 'D'], label: 'Duplicate block' },
        { id: 'copyStyles', keys: keyCaps(BLOCK_KEYS.copyStyles), label: 'Copy styles' },
        { id: 'pasteStyles', keys: keyCaps(BLOCK_KEYS.pasteStyles), label: 'Paste styles' },
      ],
    },
    {
      title: 'Panels and page',
      items: [
        { id: 'panels', keys: [alt, '1', '2', '3'], label: 'Layers, Blocks or Sections panel' },
        { id: 'sidePanels', keys: panelsKeyCaps(isMac()), label: 'Hide or show both side panels' },
        ...(ai ? [{ id: 'assistant' as const, keys: [mod, 'I'], label: 'Open or close the AI assistant', short: 'AI assistant' }] : []),
        ...(publish ? [{ id: 'publish' as const, keys: publishShortcut().keys, label: 'Publish changes', short: 'Publish' }] : []),
        { id: 'help', keys: ['?'], label: 'Show the shortcuts', short: 'All shortcuts' },
      ],
    },
  ]
  if (comments) groups.push({ title: 'Comments', items: [{ id: 'comments', keys: ['C'], label: 'Comment mode on or off' }] })
  return groups
}

/** Every shortcut in one list, in the order of `shortcutGroups`. */
export function shortcutList(options: ShortcutOptions = {}): Shortcut[] {
  return shortcutGroups(options).flatMap((group) => group.items)
}

/** Keys that act on the selected block. Without a selection they keep their normal meaning. */
const NEEDS_SELECTION = new Set<EditorAction>(['moveUp', 'moveDown', 'parent', 'hide', 'copyStyles', 'pasteStyles', 'menu', 'rename', 'group', 'ungroup'])

/** Panel keys also work in text fields (the search fields of the panels); they type nothing there. */
const PANEL_KEYS_EXCLUDED = '[role="dialog"], .drawer, .payload__modal-item'

const isPanelAction = (action: EditorAction): action is `panel:${LeftTab}` => action.startsWith('panel:')

/** How long after the menu key its `contextmenu` event may arrive (Windows sends it on key up). */
const MENU_KEY_MS = 1000

function excluded(target: EventTarget | null): boolean {
  const el = target as Element | null
  return Boolean(el?.closest?.(SHORTCUT_EXCLUDED))
}

/** True when the key event targets the page itself (nothing focused), not a control. */
function onPage(target: EventTarget | null, doc: Document): boolean {
  return target === doc.body || target === doc.documentElement || target === null
}

function hasTextSelection(doc: Document): boolean {
  const selection = doc.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim())
}

/**
 * Binds the shortcuts to one document. `forwarded: true` skips the keys the canvas iframe already
 * forwards to the admin (undo, redo, delete, escape), so they never run twice.
 */
export function bindShortcuts(runtime: Runtime, doc: Document, { forwarded }: { forwarded: boolean }): () => void {
  /** Set by Ctrl+V. A native `paste` event clears it; otherwise local storage is pasted. */
  let pasteFallback: number | null = null
  /** Set when a key opened the block menu: the browser's own `contextmenu` event for that key is dropped. */
  let menuKeyAt = 0

  const run = (action: EditorAction) => {
    const { selectedId, layout } = runtime.store.getState()
    // Content mode: only content changes, plus the items of a block that lets editors manage them.
    if (runtime.contentMode.get() && !contentModeAllows(action, layout, selectedId)) {
      if (selectedId && !isPanelAction(action)) runtime.notify(CONTENT_MODE_MESSAGE)
      return
    }
    switch (action) {
      case 'copy':
        // Local storage and the async clipboard API now; the native `copy` event below fills the
        // system clipboard too where the async API is not allowed.
        copySelection(runtime)
        return
      case 'paste':
        pasteFallback = window.setTimeout(() => {
          pasteFallback = null
          const blocks = parseClipboard(storedClipboard())
          if (blocks) pasteBlocks(runtime, blocks)
        }, 60)
        return
      case 'duplicate':
        duplicateSelection(runtime)
        return
      case 'cut':
        if (selectedId && copySelection(runtime)) removeSelection(runtime)
        return
      case 'hide':
        toggleSelectionHidden(runtime)
        return
      case 'moveUp':
      case 'moveDown':
        moveSelectionBy(runtime, action === 'moveUp' ? -1 : 1)
        return
      case 'parent': {
        const parentId = selectedId ? findLocation(runtime.store.getState().layout, selectedId)?.parentId : null
        if (parentId) runtime.store.select(parentId)
        return
      }
      case 'help':
        runtime.help.set(!runtime.help.get())
        return
      case 'assistant':
        runtime.toggleAssistant()
        return
      case 'comments':
        runtime.comments?.toggle()
        return
      case 'editText': {
        if (selectedId) startInlineEditing(runtime, selectedId)
        // A selected page region: edit its first text field on the canvas.
        const region = runtime.regions?.selected.get()
        if (!selectedId && region) startRegionEditing(runtime, region)
        return
      }
      case 'copyStyles':
        if (selectedId) copyStyles(runtime, selectedId)
        return
      case 'pasteStyles':
        pasteStyles(runtime, allSelected(runtime.store.getState()))
        return
      case 'selectAll':
        runtime.store.selectMany(selectedId ? siblingIds(layout, selectedId) : layout.blocks.map((b) => b.id))
        return
      case 'group':
        groupSelection(runtime)
        return
      case 'ungroup': {
        const [only, more] = selectionOf(runtime)
        if (only && !more) ungroupBlock(runtime, only.id)
        return
      }
      case 'menu':
        menuKeyAt = performance.now()
        openSelectionMenu(runtime)
        return
      case 'rename':
        // Outside the outline (the outline renames in its row itself).
        if (selectedId) requestRename(runtime, selectedId, 'inspector')
        return
      case 'panel:layers':
      case 'panel:blocks':
      case 'panel:sections':
        selectLeftTab(runtime, action.slice(6) as LeftTab, { focus: true })
        return
      case 'publish': {
        // The same checks as the Publish button; say why when it is disabled.
        const { changed, pending, canPublish } = publishState(runtime.doc.meta.get(), runtime.doc.busy.get(), runtime.live.get())
        if (canPublish) void publishPage(runtime)
        else if (!runtime.doc.meta.get().canUpdate) runtime.notify('You cannot publish this document.')
        else if (!changed) runtime.notify('Nothing changed since the last publish.')
        else if (pending) runtime.notify('Your last change is still saving. Publish again in a moment.')
        return
      }
      default:
        runtime.runKey(action)
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    const action = editorAction(e)
    if (!action) return
    if (isPanelAction(action)) {
      if ((e.target as Element | null)?.closest?.(PANEL_KEYS_EXCLUDED)) return
      e.preventDefault()
      run(action)
      return
    }
    if (excluded(e.target)) return
    if (action === 'assistant' && !runtime.assistant) return
    if (action === 'comments' && !runtime.comments) return
    // Collections without drafts have no Publish.
    if (action === 'publish' && !runtime.doc.meta.get().drafts) return
    if (forwarded && keyAction(e)) return
    // Escape closes an open menu or popover first; the selection stays.
    if (action === 'escape' && document.querySelector(OPEN_MENU)) return
    const { selectedId } = runtime.store.getState()
    // Enter also edits a selected page region's text; other block keys do nothing on a region.
    const editable = Boolean(selectedId) || (action === 'editText' && Boolean(runtime.regions?.selected.get()))
    if ((action === 'copy' || action === 'cut') && (hasTextSelection(doc) || !selectedId)) return
    // Without a selection these keys keep their normal meaning (Alt+arrows, Shift+Enter, Shift+F10).
    if (!editable && NEEDS_SELECTION.has(action)) return
    // Enter edits text only when nothing else has the focus (a focused button keeps its own Enter).
    // In the canvas, links and buttons inside blocks are not controls, so any target counts.
    if (action === 'editText' && (!editable || (!forwarded && !onPage(e.target, doc)))) return
    // Copy and paste keep the browser default, so the native clipboard events still fire.
    if (action !== 'copy' && action !== 'paste') e.preventDefault()
    run(action)
  }

  // The ContextMenu key and Shift+F10 also fire the browser's `contextmenu` event: the editor's
  // menu is open already, so the browser's must not open too.
  const onContextMenu = (e: MouseEvent) => {
    // A right-click (button 2) is the mouse, never the key: it opens the menu as usual.
    if (e.button === 2 || performance.now() - menuKeyAt > MENU_KEY_MS) return
    menuKeyAt = 0
    e.preventDefault()
    e.stopPropagation()
  }

  const onCopy = (e: ClipboardEvent) => {
    if (excluded(e.target) || hasTextSelection(doc)) return
    if (copySelection(runtime, e.clipboardData)) e.preventDefault()
  }

  const onPaste = (e: ClipboardEvent) => {
    if (excluded(e.target)) return
    if (pasteFallback !== null) {
      window.clearTimeout(pasteFallback)
      pasteFallback = null
    }
    const text = e.clipboardData?.getData('text/plain')
    // An empty clipboard (or no access to it): use the copy in local storage.
    const blocks = parseClipboard(text || storedClipboard())
    if (!blocks || runtime.contentMode.get()) return
    e.preventDefault()
    pasteBlocks(runtime, blocks)
  }

  doc.addEventListener('keydown', onKeyDown)
  doc.addEventListener('contextmenu', onContextMenu, true)
  doc.addEventListener('copy', onCopy)
  doc.addEventListener('paste', onPaste)
  return () => {
    if (pasteFallback !== null) window.clearTimeout(pasteFallback)
    doc.removeEventListener('keydown', onKeyDown)
    doc.removeEventListener('contextmenu', onContextMenu, true)
    doc.removeEventListener('copy', onCopy)
    doc.removeEventListener('paste', onPaste)
  }
}
