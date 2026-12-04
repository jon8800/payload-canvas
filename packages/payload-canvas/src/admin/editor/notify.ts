// Messages with an Undo button after big edits: delete, insert, duplicate and paste ("Deleted Hero
// and 23 blocks inside it", "Added Stack"). Only the person who made the change sees them. Pure:
// the caller hands in the toast functions (Payload's `toast` in the editor, a fake in tests).

import type { Block } from '../../core/types'
import { countText } from './counts'
import type { EditorStore } from './store'
import { childrenOf } from './names'

/** How many blocks are inside `block`, at every depth. */
export function descendantCount(block: Block): number {
  return childrenOf(block).reduce((total, child) => total + 1 + descendantCount(child), 0)
}

/** Longest name in a message, in characters: a longer one ends in "…", so the message stays one or two lines. */
const NAME_MAX = 40

/** The name, cut to `NAME_MAX` characters with "…". Counts whole characters, so an emoji is never split. */
export function clipName(name: string): string {
  const chars = Array.from(name.replace(/\s+/g, ' ').trim())
  return chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join('').trimEnd()}…` : chars.join('')
}

/** "Deleted Hero", or "Deleted Hero and 23 blocks inside it". */
export function deletedText(name: string, inside: number): string {
  if (inside === 0) return `Deleted ${name}`
  return `Deleted ${name} and ${countText(inside, { one: 'block', many: 'blocks' })} inside it`
}

/** "Added the Hero section". A name that already ends in "section" gets no second one. */
export function addedSectionText(label: string): string {
  const name = clipName(label) || 'new'
  return /\bsection$/i.test(name) ? `Added the ${name}` : `Added the ${name} section`
}

/** The toast functions the messages use. `onClose`: the message went away on its own or by its close button. */
export type UndoToasts = {
  show: (id: string, text: string, handlers: { onUndo: () => void; onClose: () => void }) => void
  dismiss: (id: string) => void
}

type HistoryStore = Pick<EditorStore, 'getState' | 'subscribe' | 'undo'>

/**
 * One message at a time: a new one closes the old one. A message belongs to the newest undo step
 * when it shows (the edit just made). It closes as soon as that step is no longer the newest (the
 * user's next edit, Ctrl+Z, a refused edit), so its Undo never reverses anything but its own
 * change. Edits by other people do not enter the history, so they leave the message open.
 */
export function createUndoNotices(toasts: UndoToasts) {
  let current: { id: string; stop: () => void } | null = null
  let counter = 0

  const close = () => {
    if (!current) return
    const { id, stop } = current
    current = null
    stop()
    toasts.dismiss(id)
  }

  return {
    /** Shows `text` with Undo for the store's newest undo step. Nothing shows without one. */
    show(store: HistoryStore, text: string) {
      close()
      const entry = store.getState().undoStack.at(-1)
      if (!entry) return
      const newest = () => store.getState().undoStack.at(-1) === entry
      const notice = {
        id: `builder-undo-${++counter}`,
        stop: store.subscribe(() => {
          if (!newest()) close()
        }),
      }
      current = notice
      toasts.show(notice.id, text, {
        onUndo() {
          if (current !== notice) return
          const still = newest()
          close()
          if (still) store.undo()
        },
        onClose() {
          if (current !== notice) return
          current = null
          notice.stop()
        },
      })
    },
    /** Closes the open message, if any. */
    close,
  }
}
