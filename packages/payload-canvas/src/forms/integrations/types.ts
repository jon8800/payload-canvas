// Form integrations: sending a form's submissions to other services (Slack, Mailchimp, a webhook).
// This file is the contract of one service (`FormIntegration`) and the shapes around it. A site
// adds its own service with an object of this type. Client-safe: no Payload, no Node.
//
//   const crm: FormIntegration = {
//     type: 'crm', label: 'Our CRM',
//     credentials: [{ name: 'token', label: 'API token', required: true, env: 'CRM_TOKEN' }],
//     targets: [{ key: 'email', label: 'Email', kind: 'email', required: true }],
//     async send({ mapped, credentials, fetch }) {
//       const response = await fetch('https://crm.example.com/leads', { method: 'POST', … })
//       if (!response.ok) throw await integrationError('Our CRM', response)
//     },
//   }

/** What a form field or a service's field holds. The mapping is guessed from it. */
export type FormFieldKind =
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'phone'
  | 'company'
  | 'jobTitle'
  | 'website'
  | 'address'
  | 'city'
  | 'state'
  | 'postcode'
  | 'country'
  | 'message'

/** A field of the form, as the mapping sees it. */
export type IntegrationFormField = { name: string; label: string; blockType: string }

export type FormIntegrationChoice = { label: string; value: string }

/** The `fetch` an integration gets: a time limit, a size limit, and no private network addresses. */
export type IntegrationFetch = (url: string | URL, init?: RequestInit) => Promise<Response>

/** What `load`, `targets` and `check` get. */
export type FormIntegrationContext = {
  /** The connection's credentials, decrypted. */
  credentials: Readonly<Record<string, string>>
  /** The chosen options so far. */
  options: Readonly<Record<string, unknown>>
  fetch: IntegrationFetch
  signal: AbortSignal
}

/** One setting the editor picks in the form ("Audience", "Tags"). Never a key: those are credentials. */
export type FormIntegrationOption = {
  name: string
  label: string
  /** `tags`: a list of short texts. `url`: a web address. */
  type: 'text' | 'textarea' | 'url' | 'select' | 'checkbox' | 'tags'
  description?: string
  placeholder?: string
  required?: boolean
  defaultValue?: string | boolean
  /** `select`: several values. */
  hasMany?: boolean
  /** `select`: fixed choices. */
  choices?: FormIntegrationChoice[]
  /** `select`: the choices, read from the service with the connection's key. */
  load?: (context: FormIntegrationContext) => Promise<FormIntegrationChoice[]>
  /** `text` and `textarea`: takes merge tags such as `{{name}}`. */
  mergeTags?: boolean
  /** Used only when the form names no connection (the webhook's pasted address). */
  withoutConnection?: boolean
}

/** One value of a connection, entered once by an admin and stored encrypted. */
export type FormIntegrationCredential = {
  name: string
  label: string
  /** Default true: never shown again after saving. False: a plain value, such as an address. */
  secret?: boolean
  multiline?: boolean
  required?: boolean
  description?: string
  placeholder?: string
  /** The server environment variable that gives this value when code gives none. */
  env?: string
  /** The admin can make a random value ("whsec_…") instead of pasting one. */
  generate?: boolean
  /** A readable problem with a new value, or null. Runs on the server. */
  validate?: (value: string) => string | null
}

/** A field of the service that takes an answer ("First name"). */
export type FormIntegrationTarget = {
  key: string
  label: string
  /** What it holds. Left out: read from the label. */
  kind?: FormFieldKind
  /** Without an answer for it the submission is not sent. */
  required?: boolean
}

export type IntegrationAnswer = {
  name: string
  label: string
  /** The form field's type, e.g. "email". */
  type: string
  /** The answer as people read it ("Yes" for a ticked box). */
  value: string
  /** The answer as data: true or false for a tick box, else the text. */
  raw: string | boolean
}

/** A file sent with the form: a link, with the access of its collection. */
export type IntegrationFile = { field: string; name: string; url: string }

export type IntegrationSubmission = {
  id: string
  createdAt: string
  form: { id: string; title: string }
  /** The answers in the form's order. */
  answers: IntegrationAnswer[]
  files: IntegrationFile[]
  /** The page the form was sent from. */
  pageUrl: string | null
  /** The submission in the admin. */
  adminUrl: string | null
  /** True for "Send a test". */
  test: boolean
}

export type FormIntegrationSendArgs = FormIntegrationContext & {
  submission: IntegrationSubmission
  /** The mapped answers, by target key. Empty answers are left out. */
  mapped: Readonly<Record<string, string>>
  /** The same for every try of one delivery. Send it when the service can drop repeats. */
  idempotencyKey: string
}

/** What a send did. `detail` shows in the delivery log. `skipped`: not sent, and why. */
export type FormIntegrationResult = { detail?: string; skipped?: string }

/** One service. */
export type FormIntegration = {
  /** Unique id, stored in the forms: letters, digits, "-". */
  type: string
  label: string
  /** One short sentence for the editor. */
  description?: string
  options?: FormIntegrationOption[]
  credentials?: FormIntegrationCredential[]
  /** Credentials from code. They win over `env`, and never reach the browser. */
  values?: Record<string, string | undefined>
  /** Steps to get the credentials, shown where an admin adds a connection. */
  setup?: string[]
  setupUrl?: string
  /** The fields that take answers. Left out: the service gets every answer. */
  targets?: FormIntegrationTarget[]
  /** More fields, read from the service. They join `targets` (the same key: these labels win). */
  loadTargets?: (context: FormIntegrationContext) => Promise<FormIntegrationTarget[]>
  /** Checks the credentials without sending anything. Throws when they do not work. */
  check?: (context: FormIntegrationContext) => Promise<FormIntegrationResult | void>
  /** Sends one submission. Throw a `FormIntegrationError` (or use `integrationError`) when it fails. */
  send: (args: FormIntegrationSendArgs) => Promise<FormIntegrationResult | void>
}

/**
 * A failed call with the text people see in the delivery log. `retry`: try again later. By
 * default the statuses 408, 425, 429 and 5xx are tried again and others are not.
 */
export class FormIntegrationError extends Error {
  readonly status: number | null
  readonly retry: boolean
  readonly retryAfterMs: number | null
  constructor(message: string, options: { status?: number | null; retry?: boolean; retryAfterMs?: number | null } = {}) {
    super(message)
    this.name = 'FormIntegrationError'
    this.status = options.status ?? null
    this.retry = options.retry ?? (this.status !== null && retryStatus(this.status))
    this.retryAfterMs = options.retryAfterMs ?? null
  }
}

/** The statuses worth another try: a busy or broken service, never a refused request. */
export const retryStatus = (status: number) => status === 408 || status === 423 || status === 425 || status === 429 || status >= 500

/** The wait a service asks for: `Retry-After` in seconds or as a date, or Brevo's reset header. */
export function retryAfterMs(headers: Pick<Headers, 'get'>, now = Date.now()): number | null {
  const value = headers.get('retry-after') ?? headers.get('x-sib-ratelimit-reset')
  if (!value) return null
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return seconds >= 0 ? Math.ceil(seconds * 1000) : null
  const date = Date.parse(value)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** The service's own words in an error body: JSON (`detail`, `message`, `error`, field errors) or plain text. */
export function errorTextOf(body: string): string {
  const plain = body.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return plain.slice(0, 300)
  }
  if (!data || typeof data !== 'object') return plain.slice(0, 300)
  const record = data as Record<string, unknown>
  const nested = record.error && typeof record.error === 'object' ? text((record.error as Record<string, unknown>).message) : ''
  const main = text(record.detail) || text(record.message) || nested || text(record.error) || text(record.title)
  const fields = (Array.isArray(record.errors) ? record.errors : []).flatMap((item) => {
    if (typeof item === 'string') return [item]
    if (!item || typeof item !== 'object') return []
    const { field, message } = item as Record<string, unknown>
    return text(message) ? [text(field) ? `${text(field)}: ${text(message)}` : text(message)] : []
  })
  const all = [main, ...fields.filter((line) => !main.includes(line))].filter(Boolean).join(' ')
  return (all || plain).slice(0, 500)
}

/** The error of a refused call: "Mailchimp answered 400: …". It decides itself whether to try again. */
export async function integrationError(service: string, response: Response): Promise<FormIntegrationError> {
  const said = errorTextOf(await response.text().catch(() => ''))
  const start = response.status === 401 || response.status === 403 ? `${service} refused the key (${response.status})` : `${service} answered ${response.status}`
  return new FormIntegrationError(said ? `${start}: ${said}` : `${start}.`, { status: response.status, retryAfterMs: retryAfterMs(response.headers) })
}

// ---------------------------------------------------------------------------
// What a form stores, and what the admin knows
// ---------------------------------------------------------------------------

/** The field on the forms collection (and the Form block's prop). */
export const FORM_INTEGRATIONS_FIELD = 'integrations'

/** `admin.custom` marker of that field: the builder shows the integrations editor. */
export const FORM_INTEGRATIONS_MARKER = 'builderFormIntegrations'

/** The connection whose credentials come from code or the server environment. */
export const SERVER_CONNECTION = 'server'

/** One integration of a form, as stored. Never holds a key. */
export type FormIntegrationConfig = {
  id: string
  type: string
  /** False: kept, but nothing is sent. */
  enabled?: false
  /** The connection's id. Left out: the only one of this service. */
  connection?: string
  options?: Record<string, unknown>
  /** Only what the editor changed: target key -> form field, or false for "do not send". The rest is guessed. */
  mapping?: Record<string, string | false>
  /** Send only when this tick box of the form is ticked. */
  onlyIf?: string
}

/** A service without its functions, for the browser. */
export type FormIntegrationInfo = {
  type: string
  label: string
  description: string
  options: Array<Omit<FormIntegrationOption, 'load'> & { loads?: true }>
  credentials: Array<Omit<FormIntegrationCredential, 'validate' | 'env'>>
  setup: string[]
  setupUrl: string | null
  targets: FormIntegrationTarget[]
  loadsTargets: boolean
  checks: boolean
}

/** A connection without its values, for the browser. */
export type FormConnectionInfo = { id: string; type: string; name: string; ready: boolean }

export function integrationInfo(integration: FormIntegration): FormIntegrationInfo {
  return {
    type: integration.type,
    label: integration.label,
    description: integration.description ?? '',
    options: (integration.options ?? []).map(({ load, ...option }) => ({ ...option, ...(load ? { loads: true as const } : {}) })),
    credentials: (integration.credentials ?? []).map(({ validate: _validate, env: _env, ...credential }) => credential),
    setup: integration.setup ?? [],
    setupUrl: integration.setupUrl ?? null,
    targets: integration.targets ?? [],
    loadsTargets: Boolean(integration.loadTargets),
    checks: Boolean(integration.check),
  }
}

/** True when the service needs a connection (it has a required credential). */
export const needsConnection = (info: Pick<FormIntegrationInfo, 'credentials'>) => info.credentials.some((credential) => credential.required)
