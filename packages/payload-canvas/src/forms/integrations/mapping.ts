// Which form field goes to which field of a service. The mapping is guessed from the fields' types
// and names, so an editor has nothing to do; the form stores only what the editor changed. Pure
// and client-safe: the editor shows the same guess the server sends.

import { TICK_FIELD_TYPES } from '../answers'
import type { FormFieldKind, FormIntegrationTarget, IntegrationFormField } from './types'

/** A source is a field name, or a part of a name field: `name:first` (first word), `name:rest`. */
export const FIRST_WORD = ':first'
export const OTHER_WORDS = ':rest'

const words = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** In order: "Company name" is a company, not a name. */
const KINDS: ReadonlyArray<readonly [FormFieldKind, RegExp]> = [
  ['firstName', /\b(first|given|fore|preferred) ?names?\b|\bfname\b|^first$/],
  ['lastName', /\b(last|family|sur) ?name\b|\blname\b|^last$/],
  ['email', /\be ?mail\b/],
  ['phone', /\b(phone|mobile|telephone|tel|cell|sms|whatsapp)\b/],
  ['company', /\b(company|organi[sz]ation|business|employer)\b/],
  ['jobTitle', /\b(job ?title|job ?role|position|occupation)\b/],
  ['website', /\b(web ?site|url|homepage|web address)\b/],
  ['postcode', /\b(post ?code|zip|zip ?code|postal ?code)\b/],
  ['city', /\b(city|suburb|town)\b/],
  ['state', /\b(state|province|region)\b/],
  ['country', /\bcountry\b/],
  ['address', /\b(address|street)\b/],
  ['message', /\b(message|comments?|enquiry|inquiry|questions?|details|notes?)\b|\bhow can we help\b/],
  ['fullName', /\b(full|your|contact)? ?name\b/],
]

function kindOfText(value: string): FormFieldKind | null {
  const text = words(value)
  return KINDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}

const TYPE_KINDS: Record<string, FormFieldKind> = { email: 'email', phone: 'phone', url: 'website', country: 'country', state: 'state' }
/** Fields whose answer never goes to a contact's field. */
const NO_VALUE_TYPES = new Set(['message', 'file', 'payment'])

/** What a form field holds, from its type, else its label, else its name. */
export function fieldKind(field: IntegrationFormField): FormFieldKind | null {
  if (NO_VALUE_TYPES.has(field.blockType) || TICK_FIELD_TYPES.has(field.blockType)) return null
  const kind = TYPE_KINDS[field.blockType] ?? kindOfText(field.label) ?? kindOfText(field.name)
  return kind ?? (field.blockType === 'textarea' ? 'message' : null)
}

const targetKind = (target: FormIntegrationTarget): FormFieldKind | null => target.kind ?? kindOfText(target.label) ?? kindOfText(target.key)

/** The form fields that can be sent to a service's field. */
export const mappableFields = (fields: readonly IntegrationFormField[]) => fields.filter((field) => field.name && !NO_VALUE_TYPES.has(field.blockType))

/** The guessed source of one target, or null. */
export function guessSource(target: FormIntegrationTarget, fields: readonly IntegrationFormField[]): string | null {
  const usable = mappableFields(fields)
  const kind = targetKind(target)
  if (kind) {
    const same = usable.find((field) => fieldKind(field) === kind)
    if (same) return same.name
    if (kind === 'firstName' || kind === 'lastName') {
      const full = usable.find((field) => fieldKind(field) === 'fullName')
      if (full) return `${full.name}${kind === 'firstName' ? FIRST_WORD : OTHER_WORDS}`
    }
  }
  // The same name on both sides: a "TOPIC" merge field and a "topic" question.
  const names = new Set([words(target.key), words(target.label)])
  return usable.find((field) => names.has(words(field.name)) || names.has(words(field.label)))?.name ?? null
}

/** The form field a source reads. */
export const sourceField = (source: string) => source.replace(/:(first|rest)$/, '')

/** What a target gets: its source, whether that was guessed, and whether its field is gone from the form. */
export type MappedTarget = { target: FormIntegrationTarget; source: string | null; guessed: boolean; missing: boolean }

export function resolveMapping(
  targets: readonly FormIntegrationTarget[],
  fields: readonly IntegrationFormField[],
  mapping: Readonly<Record<string, string | false>> | undefined,
): MappedTarget[] {
  const names = new Set(fields.map((field) => field.name))
  return targets.map((target) => {
    const own = mapping?.[target.key]
    if (own === undefined) return { target, source: guessSource(target, fields), guessed: true, missing: false }
    if (own === false) return { target, source: null, guessed: false, missing: false }
    return { target, source: own, guessed: false, missing: !names.has(sourceField(own)) }
  })
}

/** The answer a source names, from the answers as people read them. */
export function valueOfSource(source: string, values: Readonly<Record<string, string>>): string {
  const value = (values[sourceField(source)] ?? '').trim()
  if (source.endsWith(FIRST_WORD)) return value.split(/\s+/)[0] ?? ''
  if (source.endsWith(OTHER_WORDS)) return value.split(/\s+/).slice(1).join(' ')
  return value
}

/** The answers by target key. Targets without a source or an answer are left out. */
export function mappedValues(mapped: readonly MappedTarget[], values: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { target, source } of mapped) {
    const value = source ? valueOfSource(source, values) : ''
    if (value) out[target.key] = value
  }
  return out
}

/** `extra` over `base`: the same key takes the label and kind of the base when `extra` has none. */
export function joinTargets(base: readonly FormIntegrationTarget[], extra: readonly FormIntegrationTarget[]): FormIntegrationTarget[] {
  const more = new Map(extra.map((target) => [target.key, target]))
  const known = new Set(base.map((target) => target.key))
  return [...base.map((target) => ({ ...target, ...more.get(target.key), required: target.required })), ...extra.filter((target) => !known.has(target.key))]
}

/** The mapping's own keys as targets, for keys the service's fields are not loaded for. */
export function mappingTargets(targets: readonly FormIntegrationTarget[], mapping: Readonly<Record<string, string | false>> | undefined): FormIntegrationTarget[] {
  const known = new Set(targets.map((target) => target.key))
  return [...targets, ...Object.keys(mapping ?? {}).filter((key) => !known.has(key)).map((key) => ({ key, label: key }))]
}
