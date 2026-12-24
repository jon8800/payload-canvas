'use client'

// The calls of the form integration screens, and the services and connections they show.

import { useConfig } from '@payloadcms/ui'
import { useCallback, useEffect, useState } from 'react'

import { FORM_INTEGRATIONS_PATH, type FormIntegrationsAnswer } from '../../forms/integrations/shared'

export type Call = <T>(path: string, body?: unknown) => Promise<T | { ok: false; error: string }>

/** Calls an endpoint of the integrations. A failed request comes back as `{ ok: false, error }`. */
export function useIntegrationsCall(): Call {
  const { config } = useConfig()
  const base = `${config.serverURL ?? ''}${config.routes.api}${FORM_INTEGRATIONS_PATH}`
  return useCallback(
    async (path, body) => {
      try {
        const response = await fetch(`${base}${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          credentials: 'include',
          ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        })
        const answer: unknown = await response.json()
        if (answer && typeof answer === 'object' && 'ok' in answer) return answer as never
      } catch {
        // No connection, or an answer that is not ours.
      }
      return { ok: false, error: 'The server did not answer. Check your connection and try again.' }
    },
    [base],
  )
}

/** The last answer, so a panel that opens again shows at once. */
let known: FormIntegrationsAnswer | null = null

/** The services and connections. Read again when the person comes back to the tab, for example from the settings. */
export function useIntegrationsInfo(): { info: FormIntegrationsAnswer | null; error: string | null } {
  const call = useIntegrationsCall()
  const [state, setState] = useState<{ info: FormIntegrationsAnswer | null; error: string | null }>({ info: known, error: null })
  useEffect(() => {
    let gone = false
    const load = async () => {
      const answer = await call<FormIntegrationsAnswer>('')
      if (gone) return
      if (answer.ok) {
        known = answer
        setState({ info: answer, error: null })
      } else setState((current) => ({ info: current.info, error: answer.error }))
    }
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      gone = true
      window.removeEventListener('focus', onFocus)
    }
  }, [call])
  return state
}
