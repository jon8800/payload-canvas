'use client'

// The inspector for a selected frame part (the site's header or footer): what it is, and the way
// to edit it.

import { Button } from '@payloadcms/ui'

import { Icon } from '../icons'
import { useOpenPart } from './open'
import type { FramePartRef } from './select'

export function FramePartPane({ part }: { part: FramePartRef }) {
  const open = useOpenPart()
  return (
    <div className="builder-editor__block-pane">
      <div className="builder-editor__block-head">
        <span className="builder-editor__block-icon">
          <Icon name="lock" size={16} />
        </span>
        <span className="builder-editor__block-name">
          <span className="builder-editor__block-title">{part.label}</span>
          <span className="builder-editor__block-sub">Read only on this page</span>
        </span>
      </div>
      <div className="builder-editor__fields">
        <p className="builder-editor__hint">
          This part has its own document, so this page only shows it. A change to it shows on every page that uses it.
        </p>
        <Button buttonStyle="secondary" size="small" margin={false} onClick={() => open(part)}>
          Edit {part.label} in the builder
        </Button>
      </div>
    </div>
  )
}
