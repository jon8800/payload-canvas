// The integrations of a form for AI agents, on the server: the MCP form tools and the assistant's
// form mode read and set them with the user's access. Keys never appear.

import type { PayloadRequest } from 'payload'

import { isPlainObject } from '../../core/plainObject'
import type { Layout, RegionConfig } from '../../core/types'
import { writeRegionFields } from '../../live/regions'
import { liveRuntimeOf } from '../../live/runtime'
import { formFieldSlug } from '../blocks'
import { formFieldsIn } from '../pageForms'
import { normalizeIntegrations } from './config'
import { integrationFields } from './content'
import { integrationsForAgents, integrationStatus } from './guide'
import { askService, canEditForms, connectionInfos, formIntegrationsOf } from './runtime'
import { FORM_INTEGRATIONS_FIELD, FormIntegrationError, type FormConnectionInfo, type IntegrationFormField } from './types'

/** What the assistant's tools call. */
export type AgentIntegrations = {
  read: () => Promise<Record<string, unknown>>
  choices: (input: Record<string, unknown>) => Promise<Record<string, unknown> | { error: string }>
  write: (list: unknown) => Promise<Record<string, unknown> | { error: string }>
}

const OFF = { error: 'Form integrations are off on this site.' }

/** For the tool list, which is the same for every request. */
export const NO_INTEGRATIONS: AgentIntegrations = { read: async () => OFF, choices: async () => OFF, write: async () => OFF }

/** `integrationTypes`, `connections` and `integrationStatus` of a stored form. Nothing when integrations are off or the user may not set them. */
export async function formIntegrationsForAgent(req: PayloadRequest, doc: Record<string, unknown>, fields = integrationFields(doc.fields as never)): Promise<Record<string, unknown>> {
  const runtime = formIntegrationsOf(req.payload)
  if (!runtime || !(await canEditForms(req, runtime))) return {}
  let connections: FormConnectionInfo[]
  try {
    connections = await connectionInfos(req.payload, runtime)
  } catch (error) {
    // The form itself can still be read.
    if (error instanceof FormIntegrationError) return { integrationsError: error.message }
    throw error
  }
  const parsed = normalizeIntegrations(doc[FORM_INTEGRATIONS_FIELD], runtime.infos)
  return { integrationStatus: parsed.ok ? integrationStatus(parsed.list, runtime.infos, connections, fields) : [], ...integrationsForAgents(runtime.infos, connections) }
}

/** The choices of an option (`choices`), or the service's fields (`fields`). */
export async function integrationChoicesForAgent(req: PayloadRequest, input: Record<string, unknown>): Promise<Record<string, unknown> | { error: string }> {
  const runtime = formIntegrationsOf(req.payload)
  if (!runtime) return OFF
  if (!(await canEditForms(req, runtime))) return { error: 'You are not allowed to change forms.' }
  const text = (key: string) => (typeof input[key] === 'string' && input[key] ? (input[key] as string) : undefined)
  const option = text('option')
  try {
    const answer = await askService(req.payload, runtime, {
      type: text('type') ?? '',
      connection: text('connection'),
      options: isPlainObject(input.options) ? input.options : {},
      want: option ? { option } : 'targets',
    })
    return option ? { choices: answer.choices ?? [] } : { fields: answer.targets ?? [] }
  } catch (error) {
    if (error instanceof FormIntegrationError) return { error: error.message }
    throw error
  }
}

/** The fields of the form on the canvas, also the ones not saved yet. */
const layoutFields = (layout: Layout): IntegrationFormField[] =>
  integrationFields(formFieldsIn(layout.blocks).map((block) => ({ ...(block.props as { name?: string; label?: string }), blockType: formFieldSlug(block.type) })))

/** The integrations of the form the assistant has open. */
export function agentIntegrations(req: PayloadRequest, args: { collection: string; id: string | number; server: { field: string; regions?: RegionConfig[] }; layout: () => Layout }): AgentIntegrations {
  const load = async () =>
    (await req.payload.findByID({ collection: args.collection as never, id: args.id, depth: 0, overrideAccess: false, user: req.user, req })) as unknown as Record<string, unknown>
  const view = async (doc: Record<string, unknown>) => ({ integrations: doc[FORM_INTEGRATIONS_FIELD] ?? [], ...(await formIntegrationsForAgent(req, doc, layoutFields(args.layout()))) })
  return {
    read: async () => view(await load()),
    choices: (input) => integrationChoicesForAgent(req, input),
    write: async (list) => {
      const result = await writeRegionFields(req, {
        target: { collection: args.collection, id: args.id, field: args.server.field, drafts: false, autosave: false },
        regions: (args.server.regions ?? []).filter((region) => region.panel),
        changes: [{ path: FORM_INTEGRATIONS_FIELD, value: list }],
        runtime: liveRuntimeOf(req.payload),
      })
      return result.ok ? { ok: true, ...(await view(result.values)) } : { error: result.error }
    },
  }
}
