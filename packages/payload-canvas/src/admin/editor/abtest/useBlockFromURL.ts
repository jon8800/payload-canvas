'use client'

// Selects the block named in the URL (`?block=b_x`, see `BLOCK_PARAM`) once the canvas has drawn it.
// The list of A/B tests links here.

import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'

import { findBlock } from '../../../core'
import { BLOCK_PARAM } from '../../../plugin/links'
import type { Runtime } from '../runtime'

export function useBlockFromURL(runtime: Runtime): void {
  const id = useSearchParams().get(BLOCK_PARAM)
  useEffect(() => {
    if (!id) return
    const open = (): boolean => {
      if (!runtime.measurement.get()) return false
      if (!findBlock(runtime.store.getState().layout, id)) return true
      runtime.store.select(id)
      runtime.postToCanvas({ type: 'scrollIntoView', id })
      return true
    }
    if (open()) return
    const off = runtime.measurement.subscribe(() => {
      if (open()) off()
    })
    return off
  }, [runtime, id])
}
