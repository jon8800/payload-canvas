// The integrations a form stores: checking and cleaning the list, and saying what is missing before
// an integration can send. Pure and client-safe: the save hook, the editor and the sender use it.

import { isPlainObject } from '../../core/plainObject'
import { TICK_FIELD_TYPES } from '../answers'
import { resolveMapping, mappingTargets } from './mapping'
import { needsConnection, type FormConnectionInfo, type FormIntegrationConfig, type FormIntegrationInfo, type FormIntegrationOption, type IntegrationFormField } from './types'

/** Most integrations one form may have. */
export const MAX_INTEGRATIONS = 20
const MAX_TEXT = 4000

type OptionInfo = Omit<FormIntegrationOption, 'load'>

function cleanOption(option: OptionInfo, value: unknown): unknown {
  if (value === null || value === undefined || value === '') return undefined
  if (option.type === 'checkbox') return typeof value === 'boolean' ? value : new Error('must be true or false')
  if (option.type === 'tags' || option.hasMany) {
    const list = Array.isArray(value) ? value : [value]
    if (list.some((item) => typeof item !== 'string' && typeof item !== 'number')) return new Error('must be a list of texts')
    const out = [...new Set(list.map((item) => String(item).trim()).filter(Boolean))].slice(0, 50)
    return out.length > 0 ? out : undefined
  }
  if (typeof value !== 'string' && typeof value !== 'number') return new Error('must be text')
  const text = String(value)
  if (text.length > MAX_TEXT) return new Error(`is longer than ${MAX_TEXT} characters`)
  return text
}

export type NormalizedIntegrations = { ok: true; list: FormIntegrationConfig[] } | { ok: false; error: string }

/**
 * The list as it is stored: known services, known options, unique ids. Unknown keys go (so a key
 * pasted by an agent is never stored). An integration may be incomplete: `integrationProblems`
 * says what is missing.
 */
export function normalizeIntegrations(value: unknown, infos: readonly FormIntegrationInfo[]): NormalizedIntegrations {
  if (value === null || value === undefined || value === '') return { ok: true, list: [] }
  if (!Array.isArray(value)) return { ok: false, error: 'Integrations must be a list.' }
  if (value.length > MAX_INTEGRATIONS) return { ok: false, error: `A form can have at most ${MAX_INTEGRATIONS} integrations.` }
  const list: FormIntegrationConfig[] = []
  const used = new Set<string>()
  for (const [index, raw] of value.entries()) {
    if (!isPlainObject(raw) || typeof raw.type !== 'string' || !raw.type) return { ok: false, error: `Integration ${index + 1} has no type.` }
    const info = infos.find((item) => item.type === raw.type)
    // Agents may leave the id out. The same list always gets the same ids.
    const wanted = typeof raw.id === 'string' && /^[\w-]{1,60}$/.test(raw.id) ? raw.id : `${raw.type.replace(/[^\w-]/g, '')}-${index + 1}`
    let id = wanted
    for (let n = 2; used.has(id); n++) id = `${wanted}-${n}`
    used.add(id)
    const out: FormIntegrationConfig = { id, type: raw.type }
    if (raw.enabled === false) out.enabled = false
    if (typeof raw.connection === 'string' && raw.connection) out.connection = raw.connection.slice(0, 100)
    if (typeof raw.onlyIf === 'string' && raw.onlyIf) out.onlyIf = raw.onlyIf.slice(0, 200)
    if (raw.options !== undefined && raw.options !== null && !isPlainObject(raw.options)) return { ok: false, error: `${info?.label ?? raw.type}: options must be an object.` }
    // A service the site no longer has keeps its options, so nothing is lost when it comes back.
    const options: Record<string, unknown> = {}
    for (const option of info?.options ?? []) {
      const cleaned = cleanOption(option, (raw.options as Record<string, unknown> | undefined)?.[option.name])
      if (cleaned instanceof Error) return { ok: false, error: `${info?.label}: ${option.label} ${cleaned.message}.` }
      if (cleaned !== undefined) options[option.name] = cleaned
    }
    const kept = info ? options : ((raw.options as Record<string, unknown> | undefined) ?? {})
    if (Object.keys(kept).length > 0) out.options = kept
    if (raw.mapping !== undefined && raw.mapping !== null) {
      if (!isPlainObject(raw.mapping)) return { ok: false, error: `${info?.label ?? raw.type}: mapping must be an object.` }
      const mapping: Record<string, string | false> = {}
      for (const [key, source] of Object.entries(raw.mapping).slice(0, 200)) {
        if (source === false) mapping[key] = false
        else if (typeof source === 'string' && source) mapping[key] = source.slice(0, 200)
      }
      if (Object.keys(mapping).length > 0) out.mapping = mapping
    }
    list.push(out)
  }
  return { ok: true, list }
}

/** The options with their defaults. */
export function optionsWithDefaults(info: Pick<FormIntegrationInfo, 'options'>, options: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const option of info.options) if (option.defaultValue !== undefined) out[option.name] = option.defaultValue
  return { ...out, ...options }
}

/**
 * The connection an integration uses. One of its service is used without naming it, but only when
 * the service needs one: an optional connection (a saved webhook) is always the editor's choice.
 */
export function connectionOf<T extends { id: string; type: string }>(config: Pick<FormIntegrationConfig, 'type' | 'connection'>, info: Pick<FormIntegrationInfo, 'credentials'>, connections: readonly T[]): T | null {
  const own = connections.filter((connection) => connection.type === config.type)
  if (config.connection) return own.find((connection) => connection.id === config.connection) ?? null
  return needsConnection(info) && own.length === 1 ? own[0]! : null
}

/** `connect`: an admin has to add or repair a connection. Others: the editor fixes them in the form. */
export type IntegrationProblem = { code: 'connect' | 'choose' | 'option' | 'mapping' | 'unknown'; message: string }

/** What stops an integration from sending. Empty: it is ready. */
export function integrationProblems(
  config: FormIntegrationConfig,
  info: FormIntegrationInfo | undefined,
  connections: readonly FormConnectionInfo[],
  fields: readonly IntegrationFormField[],
): IntegrationProblem[] {
  if (!info) return [{ code: 'unknown', message: `This site no longer has the integration "${config.type}".` }]
  const problems: IntegrationProblem[] = []
  const own = connections.filter((connection) => connection.type === config.type)
  const connection = connectionOf(config, info, connections)
  if (config.connection && !connection) problems.push(own.length > 0 ? { code: 'choose', message: `The ${info.label} connection of this form was removed. Choose another one.` } : { code: 'connect', message: `${info.label} is not connected.` })
  else if (connection && !connection.ready) problems.push({ code: 'connect', message: `The ${info.label} connection "${connection.name}" has no working key.` })
  else if (!connection && needsConnection(info)) problems.push(own.length > 1 ? { code: 'choose', message: `Choose which ${info.label} connection to use.` } : { code: 'connect', message: `${info.label} is not connected.` })
  const options = optionsWithDefaults(info, config.options)
  for (const option of info.options) {
    if (!option.required || (option.withoutConnection && config.connection)) continue
    const value = options[option.name]
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) problems.push({ code: 'option', message: `Fill in "${option.label}".` })
  }
  for (const { target, source, missing } of resolveMapping(mappingTargets(info.targets, config.mapping), fields, config.mapping)) {
    if (missing) problems.push({ code: 'mapping', message: `${target.label}: the field "${source}" is no longer in the form.` })
    else if (target.required && !source) problems.push({ code: 'mapping', message: `Choose the form field for "${target.label}".` })
  }
  const box = config.onlyIf ? fields.find((field) => field.name === config.onlyIf) : null
  if (config.onlyIf && !box) problems.push({ code: 'mapping', message: `The tick box "${config.onlyIf}" is no longer in the form.` })
  // Another field with the same name says nothing about consent: nothing is sent until the editor picks a box.
  else if (box && !TICK_FIELD_TYPES.has(box.blockType)) problems.push({ code: 'mapping', message: `"${box.label}" is not a tick box any more. Choose the box that must be ticked.` })
  return problems
}
