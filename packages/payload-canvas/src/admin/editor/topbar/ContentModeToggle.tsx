'use client'

// Content mode in the top bar: a calm "Content mode" label while only text, images and links can
// change, and for designers an "Edit as client" toggle that turns content mode on and off.

import { setPreviewAsClient, useContentMode } from '../contentMode'
import { Icon } from '../icons'
import { useRuntime } from '../runtime'
import './contentMode.scss'

const LABEL_TIP = 'You can change text, images and links'

/** The "Content mode" label. Shown only in content mode. */
export function ContentModeLabel() {
  const runtime = useRuntime()
  const on = useContentMode(runtime)
  if (!on) return null
  return (
    <span className="builder-bar__content-mode" data-tooltip={LABEL_TIP} aria-label={`Content mode. ${LABEL_TIP}.`}>
      <Icon name="rename" size={12} />
      Content mode
    </span>
  )
}

/**
 * "Edit as client": designers see and edit the page as a client does (content mode). Its own icon,
 * a person with a pencil, so it never reads as the Preview button's eye. Hidden for clients.
 */
export function PreviewAsClientToggle() {
  const runtime = useRuntime()
  const on = useContentMode(runtime)
  if (!runtime.canEditDesign) return null
  const tip = on ? 'On. Click to go back to full editing' : 'Change only text, images and links, as a client does'
  return (
    <button
      type="button"
      className="builder-editor__icon-button"
      aria-pressed={on}
      aria-label="Edit as client"
      data-tooltip={`Edit as client · ${tip}`}
      onClick={() => setPreviewAsClient(runtime, !on)}
    >
      <Icon name="userEdit" />
    </button>
  )
}
