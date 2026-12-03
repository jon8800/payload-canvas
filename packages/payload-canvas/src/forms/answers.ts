// The checks of one form answer: required, and the format of email, number, phone, web address,
// date, choice, checkboxes and file fields. Pure and client-safe: the site's form shows these messages under
// the field, and the submissions hook (`formSubmissionConditions`) runs the same checks again.

import type { FormFieldLike, FormValue } from './conditions'
import { isEmptyFormValue } from './conditions'

/** A form field with what its checks read. */
export type FormAnswerField = FormFieldLike & {
  label?: string | null
  options?: ReadonlyArray<{ value?: string | null }> | null
  /** The field's own message for a missing answer (the "Error message" setting). Empty: a message from the type and label. */
  errorMessage?: string | null
  /** Checkboxes: the fewest and the most options to tick, and whether values that are not options count. */
  minPicks?: number | null
  maxPicks?: number | null
  allowOther?: boolean | null
}

/** The field type whose answer is several ticked options. */
export const CHECKBOXES_FIELD_TYPE = 'checkboxes'

/**
 * The ticked values of a checkboxes answer: a list, or the values joined by commas (as the
 * submission stores them). Blank and repeated values go.
 */
export function formPicks(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map((part) => String(part)) : typeof value === 'string' ? value.split(',') : []
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))]
}

/** A whole number limit of a checkboxes field, or null when it has none. */
const pickLimit = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null)

/** The message for a checkboxes answer with the wrong number of picks or a value that is no option. */
function picksProblem(field: FormAnswerField, picks: readonly string[]): string {
  const min = pickLimit(field.minPicks)
  const max = pickLimit(field.maxPicks)
  if (min !== null && picks.length < min) return min === 1 ? 'Choose at least one option.' : `Choose at least ${min} options.`
  if (max !== null && max > 0 && picks.length > max) return max === 1 ? 'Choose only one option.' : `Choose at most ${max} options.`
  if (field.allowOther) return ''
  const options = (field.options ?? []).map((o) => o?.value).filter((v): v is string => typeof v === 'string')
  return options.length === 0 || picks.every((pick) => options.includes(pick)) ? '' : 'Choose from the options.'
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Digits, spaces, "+", "-", ".", "(" and ")". At least 6 and at most 15 digits (E.164). */
const PHONE = /^\+?[\d\s().-]+$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Field types whose answer is a tick (true or false). */
export const TICK_FIELD_TYPES: ReadonlySet<string> = new Set(['checkbox', 'consent'])

/** Field types that take no answer from the visitor. */
const NO_ANSWER = new Set(['message'])

/** True for "+1 (555) 123-4567" and other phone numbers with 6 to 15 digits. */
export function isPhoneNumber(text: string): boolean {
  if (!PHONE.test(text)) return false
  const digits = text.replace(/\D/g, '').length
  return digits >= 6 && digits <= 15
}

/** True for "https://example.com/page" and "example.com". Only http and https. */
export function isWebAddress(text: string): boolean {
  if (/\s/.test(text)) return false
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(withScheme)
    return (url.protocol === 'https:' || url.protocol === 'http:') && /^[^.]+(\.[^.]+)+$/.test(url.hostname)
  } catch {
    return false
  }
}

/** True for a real calendar date written as YYYY-MM-DD (the value of `<input type="date">`). */
export function isDateText(text: string): boolean {
  const match = DATE.exec(text)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Field types where the visitor picks one option of a list. */
const CHOICE_TYPES: ReadonlySet<string> = new Set(['select', 'radio', 'country', 'state'])

/** First words that make a label a question, a sentence or an instruction, not a thing: "How did you…", "Tell us…", "The…". */
const NOT_A_NOUN: ReadonlySet<string> = new Set(
  [
    'how what why when where who whom whose which',
    'do does did are is was were have has had can could will would should may might',
    'please tell describe enter choose select pick list write give share provide upload add any',
    'i we you if a an the my our their his her its this that these those',
  ]
    .join(' ')
    .split(' '),
)

/** Longest label, in words, that still reads as a thing after "Enter your". */
const MAX_NOUN_WORDS = 5

/**
 * The label as a noun phrase that fits after "Enter your" or "for": "First Name" -> "first name",
 * "Your email" -> "email", "CV" -> "CV". Null when the label cannot take "your": a question, a
 * sentence, an instruction, or a label that starts with "a", "the", "my" and so on. Without a
 * label, the field's name in words ("first_name" -> "first name").
 */
export function formLabelNoun(field: Pick<FormAnswerField, 'label' | 'name'>): string | null {
  const label = field.label?.trim()
  const raw = label || (field.name ?? '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
  // A trailing "*" or ":" is decoration ("Name *", "Email:").
  const text = raw.replace(/[\s*:]+$/, '')
  if (!text || /[?!.,;:"]/.test(text)) return null
  const words = text.split(/\s+/)
  if (words[0].toLowerCase() === 'your') words.shift()
  if (words.length === 0 || words.length > MAX_NOUN_WORDS || NOT_A_NOUN.has(words[0].toLowerCase())) return null
  // "First Name" -> "first name". Acronyms and mixed case stay: "CV", "ABN", "iPhone".
  return words.map((word) => (/^[A-Z][a-z]*$/.test(word) ? word.toLowerCase() : word)).join(' ')
}

/** The message for a required field left empty, or a box left unticked. */
function missingAnswer(field: FormAnswerField, type: string): string {
  const own = field.errorMessage?.trim()
  if (own) return own
  if (TICK_FIELD_TYPES.has(type)) return 'Tick this box to continue.'
  if (type === 'country') return 'Choose a country.'
  if (type === 'state') return 'Choose a state.'
  if (CHOICE_TYPES.has(type)) return 'Choose an option.'
  if (type === CHECKBOXES_FIELD_TYPE) {
    const min = pickLimit(field.minPicks) ?? 1
    return min > 1 ? `Choose at least ${min} options.` : 'Choose at least one option.'
  }
  if (type === 'file') return 'Choose a file.'
  const noun = formLabelNoun(field)
  if (noun) return `Enter your ${noun}.`
  return field.label?.trim().endsWith('?') ? 'Please answer this question.' : 'Please fill in this field.'
}

/**
 * The message for an answer, or '' when it is fine. `value` is what the visitor entered: text,
 * or a boolean for a checkbox or consent box. A checkboxes value is the ticked values joined by
 * commas (`formPicks` reads it). A file field's value is the file name. A required
 * field left empty gets its own `errorMessage` when it has one. The messages read well for any
 * label: "Enter your first name.", "Choose an option.", "Please answer this question.".
 */
export function formAnswerProblem(field: FormAnswerField, value: FormValue): string {
  const type = field.blockType ?? 'text'
  if (NO_ANSWER.has(type)) return ''
  if (TICK_FIELD_TYPES.has(type)) return field.required && value !== true ? missingAnswer(field, type) : ''
  const text = value === null || value === undefined || typeof value === 'boolean' ? '' : String(value).trim()
  if (isEmptyFormValue(text)) return field.required ? missingAnswer(field, type) : ''
  const noun = formLabelNoun(field)
  switch (type) {
    case 'email':
      return EMAIL.test(text) ? '' : 'Enter an email address like name@example.com.'
    case 'number':
      return Number.isFinite(Number(text)) ? '' : noun ? `Enter a number for ${noun}.` : 'Enter a number.'
    case 'phone':
      return isPhoneNumber(text) ? '' : 'Enter a phone number, for example +1 555 123 4567.'
    case 'url':
      return isWebAddress(text) ? '' : 'Enter a web address like https://example.com.'
    case 'date':
      return isDateText(text) ? '' : 'Enter a date.'
    case CHECKBOXES_FIELD_TYPE:
      return picksProblem(field, formPicks(text))
    case 'select':
    case 'radio': {
      const options = (field.options ?? []).map((o) => o?.value).filter((v): v is string => typeof v === 'string')
      return options.length === 0 || options.includes(text) ? '' : noun ? `Choose one of the options for ${noun}.` : 'Choose one of the options.'
    }
    default:
      return ''
  }
}

/**
 * A message with the field it is about, for a list of problems away from the fields (the
 * submissions hook, the no-JavaScript result): "Tattoos: Choose an option.", and after a question
 * "Have you worked here before? Choose an option.". No label: the field's name.
 */
export function formProblemWithLabel(field: Pick<FormAnswerField, 'label' | 'name'>, message: string): string {
  const label = (field.label?.trim() || field.name || '').replace(/[\s:]+$/, '')
  if (!label) return message
  return /[?!.]$/.test(label) ? `${label} ${message}` : `${label}: ${message}`
}
