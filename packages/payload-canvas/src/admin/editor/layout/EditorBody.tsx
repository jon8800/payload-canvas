'use client'

import { Suspense, type PropsWithChildren, type ReactNode } from 'react'

import type { HiddenPanels } from './collapse'

/**
 * The editor's panels and canvas, with their own Suspense boundary.
 *
 * Something inside may suspend: Payload's Lexical field (`RenderLexical`) arrives as a
 * server-rendered component. Without a boundary here, the nearest boundary above the editor waits.
 * In Strict Mode (development), React runs every effect inside a boundary again when the boundary
 * shows its content, the editor's live session too: it closes, the editor shows its loading state,
 * the panels mount again and the field suspends again, without end. Here only the panels wait, and
 * the live session stays open.
 */
export function EditorBody({ fallback, hidden, children }: PropsWithChildren<{ fallback: ReactNode; hidden?: HiddenPanels }>) {
  return (
    <Suspense fallback={fallback}>
      <div className="builder-editor__body" data-hide-left={hidden?.left || undefined} data-hide-right={hidden?.right || undefined}>
        {children}
      </div>
    </Suspense>
  )
}
