// What the endpoints and the admin components share. Client-safe.

import type { DeliveryView } from './deliveries'
import type { FormConnectionInfo, FormIntegrationInfo, FormIntegrationTarget } from './types'

export type { DeliveryView, DeliveryStatus } from './deliveries'
export type { FormConnectionsCustom, FormConnectionView } from './connections'

/** Path of the endpoints, after the API route. */
export const FORM_INTEGRATIONS_PATH = '/builder/form-integrations'

export type FormIntegrationsAnswer = {
  ok: true
  integrations: FormIntegrationInfo[]
  connections: FormConnectionInfo[]
  /** The page with the keys, or null when this user may not open it. */
  settingsUrl: string | null
  /** The signed-in user's address, for "Send a test". */
  userEmail: string | null
}

export type AskAnswer =
  | { ok: true; choices?: Array<{ label: string; value: string }>; targets?: FormIntegrationTarget[]; detail?: string }
  | { ok: false; error: string }

export type TestAnswer = { ok: true; detail: string } | { ok: false; error: string }

export type SendAgainAnswer = { ok: true; delivery: DeliveryView } | { ok: false; error: string }
