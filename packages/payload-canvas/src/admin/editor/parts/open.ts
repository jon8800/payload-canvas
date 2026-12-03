'use client'

import { useConfig, useRouteTransition } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'

import { editSectionPath } from '../Library'
import type { FramePartRef } from './select'

/**
 * Opens a frame part's document in the full-screen builder. **Back** there returns to this page,
 * as for "Edit component".
 */
export function useOpenPart(): (part: FramePartRef) => void {
  const router = useRouter()
  const { startRouteTransition } = useRouteTransition()
  const {
    config: { routes },
  } = useConfig()
  return (part) => {
    const href = editSectionPath(routes.admin, part.collection, part.id, `${window.location.pathname}${window.location.search}`)
    startRouteTransition(() => router.push(href))
  }
}
