// The content of a submission for a service: the answers with their labels, the files as links, and
// sample answers for "Send a test". Pure and client-safe.

import { TICK_FIELD_TYPES } from '../answers'
import { formAnswers } from '../mergeTags'
import { fieldKind } from './mapping'
import type { FormFieldKind, IntegrationAnswer, IntegrationFile, IntegrationFormField } from './types'

type FieldRow = { blockType?: string | null; name?: string | null; label?: string | null; options?: Array<{ label?: string | null; value?: string | null }> | null }
type AnswerRow = { field?: string | null; value?: unknown }

/** The named fields of a stored form. */
export function integrationFields(fields: readonly FieldRow[] | null | undefined): IntegrationFormField[] {
  return (fields ?? []).flatMap((field) => (field.name ? [{ name: field.name, label: field.label?.trim() || field.name, blockType: field.blockType ?? 'text' }] : []))
}

/** An address with the site's origin in front of a path. Null when it is not a web address. */
export function absoluteUrl(url: string, site: string | null): string | null {
  try {
    const parsed = site ? new URL(url, site) : new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  } catch {
    return null
  }
}

/** The links in a file field's answer: `cv.pdf (https://site/api/form-files/file/cv.pdf), …` (forms/uploads.ts). */
export function filesOfAnswer(field: string, value: string, site: string | null): IntegrationFile[] {
  return [...value.matchAll(/(?:^|, )(.+?) \(((?:https?:\/\/|\/)[^\s)]+)\)(?=, |$)/g)].flatMap((match) => {
    const url = absoluteUrl(match[2]!, site)
    return url ? [{ field, name: match[1]!, url }] : []
  })
}

/** The answers and files of a stored submission, in the form's order. */
export function submissionContent(fields: readonly FieldRow[] | null | undefined, rows: readonly AnswerRow[] | null | undefined, site: string | null): { answers: IntegrationAnswer[]; files: IntegrationFile[] } {
  const types = new Map((fields ?? []).flatMap((field) => (field.name ? [[field.name, field.blockType ?? 'text'] as const] : [])))
  const files: IntegrationFile[] = []
  const answers = formAnswers(
    (fields ?? []).map((field) => ({ blockType: field.blockType ?? undefined, name: field.name, label: field.label })),
    rows,
  ).map((answer): IntegrationAnswer => {
    const type = types.get(answer.name) ?? 'text'
    if (type === 'file') files.push(...filesOfAnswer(answer.name, answer.value, site))
    return { ...answer, type, raw: TICK_FIELD_TYPES.has(type) ? answer.value === 'Yes' : answer.value }
  })
  return { answers, files }
}

export const answerValues = (answers: readonly IntegrationAnswer[]): Record<string, string> => Object.fromEntries(answers.map((answer) => [answer.name, answer.value]))

const SAMPLE_KINDS: Record<FormFieldKind, string> = {
  email: 'test@example.com',
  firstName: 'Alex',
  lastName: 'Sample',
  fullName: 'Alex Sample',
  phone: '+61 2 5550 1234',
  company: 'Sample Pty Ltd',
  jobTitle: 'Manager',
  website: 'https://example.com',
  address: '1 Sample Street',
  city: 'Sydney',
  state: 'NSW',
  postcode: '2000',
  country: 'AU',
  message: 'This is a test from your website.',
}

/** Made-up answers for "Send a test". `email`: the address the person chose for it. */
export function sampleRows(fields: readonly FieldRow[] | null | undefined, email: string | null): AnswerRow[] {
  return (fields ?? []).flatMap((field) => {
    if (!field.name || field.blockType === 'message' || field.blockType === 'file') return []
    const type = field.blockType ?? 'text'
    const row = (value: string) => [{ field: field.name!, value }]
    if (TICK_FIELD_TYPES.has(type)) return row('true')
    if (type === 'select' || type === 'radio' || type === 'checkboxes') return row(field.options?.[0]?.label ?? field.options?.[0]?.value ?? 'Sample choice')
    if (type === 'number') return row('1')
    if (type === 'date') return row(new Date().toISOString().slice(0, 10))
    const kind = fieldKind({ name: field.name, label: field.label ?? field.name, blockType: type })
    if (kind === 'email') return row(email ?? SAMPLE_KINDS.email)
    return row(kind ? SAMPLE_KINDS[kind] : 'Sample answer')
  })
}
