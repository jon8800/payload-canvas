'use client'

import { useCallback, useEffect, useState } from 'react'

import type { AbResultsResponse } from '../../../abtests/endpoints'
import type { Runtime } from '../runtime'
import { useValueSelector } from '../valueStore'

type Loaded = Extract<AbResultsResponse, { ok: true }>
export type ResultsState = { key: string; data: Loaded | null; error: string | null }

const REFRESH_MS = 20_000

/** The numbers of a test: now, after a publish, when the window gets the focus, and every 20 seconds. */
export function useAbResults(runtime: Runtime, key: string): { state: ResultsState | null; reload: () => void } {
  const endpoint = runtime.config.abTests?.endpoint
  const [state, setState] = useState<ResultsState | null>(null)
  const publishedAt = useValueSelector(runtime.doc.meta, (meta) => meta.publishedAt)
  const [turn, setTurn] = useState(0)
  const reload = useCallback(() => setTurn((n) => n + 1), [])

  useEffect(() => {
    if (!endpoint) return
    const controller = new AbortController()
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const response = await fetch(`${endpoint}/results?test=${encodeURIComponent(key)}`, { credentials: 'include', signal: controller.signal })
        const body = (await response.json()) as AbResultsResponse
        setState(body.ok ? { key, data: body, error: null } : { key, data: null, error: body.error })
      } catch {
        // Offline: the last numbers stay.
        if (!controller.signal.aborted) setState((last) => (last?.key === key && last.data ? last : { key, data: null, error: 'The numbers cannot be loaded. Check your connection.' }))
      }
    }
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [endpoint, key, publishedAt, turn])

  // Numbers of another test never show for this one.
  return { state: state?.key === key ? state : null, reload }
}

/** Sets the numbers of a test to zero. An error message, or null. */
export async function resetResults(runtime: Runtime, key: string): Promise<string | null> {
  try {
    const response = await fetch(`${runtime.config.abTests?.endpoint}/reset`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: key }),
    })
    const body = (await response.json()) as AbResultsResponse
    return body.ok ? null : body.error
  } catch {
    return 'The numbers could not be reset. Check your connection and try again.'
  }
}
