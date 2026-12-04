'use client'

// The undo messages (see notify.ts) as Payload toasts: the admin's own Sonner toaster, with its
// live region, so a screen reader reads them. A message stays 8 seconds, longer than Payload's 4,
// to leave time to reach Undo; hovering it pauses the timer. Ctrl+Z works as well. It shows at the
// bottom centre, over the canvas: at the bottom right it would cover the inspector's fields.

import { toast } from '@payloadcms/ui'

import { createUndoNotices } from './notify'
import type { EditorStore } from './store'

import './notify.scss'

const UNDO_MS = 8000

const notices = createUndoNotices({
  show(id, text, { onUndo, onClose }) {
    toast(text, {
      id,
      duration: UNDO_MS,
      position: 'bottom-center',
      className: 'builder-undo-toast',
      classNames: { actionButton: 'builder-undo-toast__action' },
      action: { label: 'Undo', onClick: onUndo },
      onDismiss: onClose,
      onAutoClose: onClose,
    })
  },
  dismiss: (id) => toast.dismiss(id),
})

/** Shows `text` with an Undo button for the edit just made (the store's newest undo step). */
export function showUndo(store: EditorStore, text: string) {
  notices.show(store, text)
}
