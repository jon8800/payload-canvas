// Server-only: the small file that counts goals on pages without a test.
import type { Payload } from 'payload'
import { cache, Suspense } from 'react'

import { abTestsConfigOf } from '../../abtests/config'
import { AB_GOALS_VERSION } from '../../abtests/endpoints'
import { needsGoalsScript } from '../../abtests/sync'

export type AbTestScriptProps = {
  /** The Payload instance, or the promise `getPayload` returns. */
  payload: Payload | Promise<Payload>
  /** Origin to put before the API path, for a site on another host than Payload. Default: none (same origin). */
  origin?: string
}

/** Once per request, also when the layout and the page both ask. */
const needed = cache(async (payload: Payload): Promise<boolean> => {
  const config = abTestsConfigOf(payload.config)
  if (!config) return false
  try {
    return await needsGoalsScript(payload, config)
  } catch (error) {
    payload.logger.error({ err: error, msg: '[websiteBuilder] Could not read the running A/B tests.' })
    return false
  }
})

/**
 * For the root layout, on every page: counts the goals "Visit a page" and "Custom event" of A/B
 * tests, which visitors can reach on pages without a test. Nothing while no running test has such a
 * goal; else one `async` script of about 1 KB that the browser keeps. `BuilderHead` includes it.
 */
export function AbTestScript(props: AbTestScriptProps) {
  return (
    <Suspense fallback={null}>
      <GoalsScript {...props} />
    </Suspense>
  )
}

async function GoalsScript({ payload: payloadOrPromise, origin = '' }: AbTestScriptProps) {
  const payload = await payloadOrPromise
  if (!(await needed(payload))) return null
  return <script async src={`${origin}${abTestsConfigOf(payload.config)!.endpoint}/goals.js?v=${AB_GOALS_VERSION}`} />
}
