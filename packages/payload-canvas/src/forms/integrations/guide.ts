// The integrations for AI agents (MCP tools and the assistant): the format in words, and what this
// site offers. Never a key: agents see connections by id and name.

import type { FormIntegrationConfig, FormIntegrationInfo, FormConnectionInfo, IntegrationFormField } from './types'
import { integrationProblems } from './config'
import { resolveMapping } from './mapping'

export const FORM_INTEGRATIONS_GUIDE = [
  'INTEGRATIONS (the setting `integrations`): where the form sends each answer, e.g. Slack or Mailchimp. A list that REPLACES all integrations; keep the `id` of the ones you keep.',
  '[{ id?, type, enabled?: false, connection?, options?, mapping?, onlyIf? }].',
  '- type: one of `integrationTypes`. options: that type\'s options by name. connection: the id of a connection of that type; leave it out when there is only one.',
  '- mapping: leave it out. The site matches the form\'s fields to the service\'s fields by itself (getForm shows the result in `integrationStatus`). Set only what must change: { "<service field>": "<form field name>" }, or false to not send it. "name:first" is the first word of an answer and "name:rest" the other words.',
  '- onlyIf: the name of a tick box; the answer is sent only when it is ticked. Use it with a newsletter tick box.',
  '- Keys and secret addresses are never part of a form and you cannot read or set them. When `connections` has none for a type, tell the user to add one in the admin under "Form integrations".',
].join('\n')

export type IntegrationsForAgents = {
  integrationTypes: Array<Record<string, unknown>>
  connections: Array<{ id: string; type: string; name: string; ready: boolean }>
}

export function integrationsForAgents(infos: readonly FormIntegrationInfo[], connections: readonly FormConnectionInfo[]): IntegrationsForAgents {
  return {
    integrationTypes: infos.map((info) => ({
      type: info.type,
      label: info.label,
      description: info.description,
      options: info.options.map((option) => ({
        name: option.name,
        type: option.type,
        label: option.label,
        ...(option.required ? { required: true } : {}),
        ...(option.hasMany || option.type === 'tags' ? { list: true } : {}),
        ...(option.defaultValue === undefined ? {} : { default: option.defaultValue }),
        ...(option.choices ? { choices: option.choices } : {}),
        ...(option.loads ? { note: 'An id of the service. listIntegrationChoices gives the ids.' } : option.withoutConnection ? { note: 'Only without a connection.' } : {}),
      })),
      ...(info.targets.length > 0 ? { fields: info.targets.map((target) => target.key) } : {}),
    })),
    connections: connections.map(({ id, type, name, ready }) => ({ id, type, name, ready })),
  }
}

/** Per integration: whether it can send, what is missing, and where each answer goes. */
export function integrationStatus(list: readonly FormIntegrationConfig[], infos: readonly FormIntegrationInfo[], connections: readonly FormConnectionInfo[], fields: readonly IntegrationFormField[]): Array<Record<string, unknown>> {
  return list.map((config) => {
    const info = infos.find((item) => item.type === config.type)
    const problems = integrationProblems(config, info, connections, fields).map((problem) => problem.message)
    const mapped = resolveMapping(info?.targets ?? [], fields, config.mapping).flatMap((item) => (item.source ? [[item.target.key, item.source] as const] : []))
    return { id: config.id, type: config.type, ready: problems.length === 0 && config.enabled !== false, ...(problems.length > 0 ? { problems } : {}), ...(mapped.length > 0 ? { sends: Object.fromEntries(mapped) } : {}) }
  })
}
