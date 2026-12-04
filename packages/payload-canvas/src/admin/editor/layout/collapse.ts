// Hiding and showing the editor's side panels, so the canvas gets the whole width on a laptop.
// The choice stays in this browser (local storage), like the panel sizes (panels.ts).
// Ctrl+\ (⌘\ on a Mac) hides both panels, or shows both again. Opening something that lives in a
// hidden panel (a left tab, the assistant, comments, a rename in the inspector) shows that panel.

import type { Runtime } from '../runtime'
import { createValueStore, type ValueStore } from '../valueStore'
import type { PanelId } from './panels'

export type HiddenPanels = Readonly<Record<PanelId, boolean>>

export const NO_HIDDEN_PANELS: HiddenPanels = { left: false, right: false }

const STORAGE_KEY = 'payload-builder:hidden-panels'

/** Panel keys stay out of Payload's dialogs and drawers, which have their own keys. */
const KEY_EXCLUDED = '[role="dialog"], .drawer, .payload__modal-item'

/** The stored value, as written by `serializeHidden`. Anything else: both panels show. */
export function parseHidden(raw: string | null | undefined): HiddenPanels {
  if (!raw) return NO_HIDDEN_PANELS
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return NO_HIDDEN_PANELS
    const record = value as Record<string, unknown>
    return { left: record.left === true, right: record.right === true }
  } catch {
    return NO_HIDDEN_PANELS
  }
}

/** Null when both panels show: nothing to store. */
export function serializeHidden(hidden: HiddenPanels): string | null {
  if (!hidden.left && !hidden.right) return null
  return JSON.stringify({ ...(hidden.left ? { left: true } : {}), ...(hidden.right ? { right: true } : {}) })
}

/**
 * The next state. One panel flips. `both` hides both while either shows, and shows both when both
 * are hidden.
 */
export function toggledPanels(hidden: HiddenPanels, which: PanelId | 'both'): HiddenPanels {
  if (which !== 'both') return { ...hidden, [which]: !hidden[which] }
  const hide = !hidden.left || !hidden.right
  return { left: hide, right: hide }
}

type KeyInfo = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/**
 * Ctrl+\ or ⌘\: hide or show both panels (as in Figma). Browsers give this key no meaning. Layouts
 * without a "\" key of their own use the physical key next to Enter.
 */
export function isPanelsKey(e: KeyInfo): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false
  return e.key === '\\' || e.code === 'Backslash'
}

/** Key caps of the panels key, for tooltips and the shortcut list. */
export function panelsKeyCaps(mac: boolean): string[] {
  return mac ? ['⌘', '\\'] : ['Ctrl', '\\']
}

/** The panels key as text: "Ctrl+\" or "⌘\". */
export function panelsKeyText(mac: boolean): string {
  return mac ? '⌘\\' : 'Ctrl+\\'
}

function readHidden(): HiddenPanels {
  try {
    return parseHidden(localStorage.getItem(STORAGE_KEY))
  } catch {
    return NO_HIDDEN_PANELS
  }
}

function writeHidden(hidden: HiddenPanels) {
  try {
    const value = serializeHidden(hidden)
    if (value === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

const stores = new WeakMap<Runtime, ValueStore<HiddenPanels>>()

/** Which side panels are hidden in this editor. */
export function hiddenPanels(runtime: Runtime): ValueStore<HiddenPanels> {
  const existing = stores.get(runtime)
  if (existing) return existing
  const store = createValueStore<HiddenPanels>(typeof window === 'undefined' ? NO_HIDDEN_PANELS : readHidden())
  store.subscribe(() => writeHidden(store.get()))
  stores.set(runtime, store)
  return store
}

export function togglePanels(runtime: Runtime, which: PanelId | 'both') {
  const store = hiddenPanels(runtime)
  store.set(toggledPanels(store.get(), which))
}

/** Shows a hidden panel. Nothing happens when it shows already. */
export function showPanel(runtime: Runtime, id: PanelId) {
  const store = hiddenPanels(runtime)
  const hidden = store.get()
  if (hidden[id]) store.set({ ...hidden, [id]: false })
}

/** Binds the panels key to one document: the admin's, or the canvas iframe's. */
export function bindPanelsKey(runtime: Runtime, doc: Document): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !isPanelsKey(e)) return
    if ((e.target as Element | null)?.closest?.(KEY_EXCLUDED)) return
    e.preventDefault()
    togglePanels(runtime, 'both')
  }
  doc.addEventListener('keydown', onKeyDown)
  return () => doc.removeEventListener('keydown', onKeyDown)
}
