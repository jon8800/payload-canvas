// Mailchimp, HubSpot and Brevo: each submission adds or updates a contact by email address.
// https://mailchimp.com/developer/marketing/api/list-members/add-or-update-list-member/
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
// https://developers.brevo.com/reference/create-contact

import { createHash } from 'node:crypto'

import { isEmailAddress } from '../../summary'
import {
  FormIntegrationError,
  integrationError,
  type FormIntegration,
  type FormIntegrationContext,
  type FormIntegrationTarget,
  type IntegrationFetch,
} from '../types'

const EMAIL: FormIntegrationTarget = { key: 'email', label: 'Email', kind: 'email', required: true }

/** The mapped email address. A bad address is a refused contact, not a reason to try again. */
function emailOf(mapped: Readonly<Record<string, string>>): string {
  const email = (mapped.email ?? '').trim()
  if (!isEmailAddress(email)) throw new FormIntegrationError(`"${email}" is not an email address.`, { retry: false })
  return email
}

type Api = (path: string, init?: { method?: string; body?: unknown; accept?: number[] }) => Promise<{ status: number; data: Record<string, unknown> }>

/** JSON calls to one service. A refused call throws, unless its status is in `accept`. */
function apiOf(service: string, base: string, headers: Record<string, string>, fetch: IntegrationFetch): Api {
  return async (path, init = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { accept: 'application/json', ...headers, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
    if (!response.ok && !init.accept?.includes(response.status)) throw await integrationError(service, response)
    const text = await response.text()
    try {
      return { status: response.status, data: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
    } catch {
      return { status: response.status, data: {} }
    }
  }
}

const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object') : [])
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? [value] : [])
const without = (mapped: Readonly<Record<string, string>>, key: string) => Object.fromEntries(Object.entries(mapped).filter(([name]) => name !== key))

// --- Mailchimp ---------------------------------------------------------------------------------

/** The data centre at the end of a Mailchimp key ("…-us19"), which names the server to call. */
const mailchimpDataCentre = (key: string) => /-([a-z]{2,4}\d{1,3})$/.exec(key)?.[1] ?? null

/** Merge fields that take a plain text answer. An address needs its parts, a birthday its own format. */
const MAILCHIMP_TEXT_TYPES = new Set(['text', 'number', 'phone', 'date', 'url', 'imageurl', 'zip', 'radio', 'dropdown'])

export type MailchimpIntegrationOptions = { apiKey?: string; /** For tests: a server that stands in for the Mailchimp API. */ baseUrl?: string }

export function mailchimpIntegration(options: MailchimpIntegrationOptions = {}): FormIntegration {
  const api = ({ credentials, fetch }: Pick<FormIntegrationContext, 'credentials' | 'fetch'>) => {
    const key = credentials.apiKey!
    const centre = mailchimpDataCentre(key)
    if (!centre) throw new FormIntegrationError('The Mailchimp key is not complete: it ends with a dash and letters such as "-us19".', { retry: false })
    return apiOf('Mailchimp', options.baseUrl ?? `https://${centre}.api.mailchimp.com/3.0`, { authorization: `Bearer ${key}` }, fetch)
  }
  return {
    type: 'mailchimp',
    label: 'Mailchimp',
    description: 'Add people to a Mailchimp audience.',
    values: { apiKey: options.apiKey },
    options: [
      {
        name: 'audience',
        label: 'Audience',
        type: 'select',
        required: true,
        load: async (context) =>
          rows((await api(context)('/lists?count=1000&fields=lists.id,lists.name')).data.lists).map((list) => ({ label: String(list.name), value: String(list.id) })),
      },
      { name: 'tags', label: 'Tags', type: 'tags', description: 'Added to each person. New tags are made for you.' },
      {
        name: 'doubleOptIn',
        label: 'Ask new people to confirm by email',
        type: 'checkbox',
        defaultValue: true,
        description: 'Mailchimp sends them an email first, and adds them when they click the link in it.',
      },
    ],
    targets: [EMAIL, { key: 'FNAME', label: 'First name', kind: 'firstName' }, { key: 'LNAME', label: 'Last name', kind: 'lastName' }, { key: 'PHONE', label: 'Phone', kind: 'phone' }],
    loadTargets: async (context) => {
      if (!context.options.audience) return []
      const { data } = await api(context)(`/lists/${encodeURIComponent(String(context.options.audience))}/merge-fields?count=1000&fields=merge_fields.tag,merge_fields.name,merge_fields.type`)
      return rows(data.merge_fields).flatMap((field) => (MAILCHIMP_TEXT_TYPES.has(String(field.type)) ? [{ key: String(field.tag), label: String(field.name) }] : []))
    },
    setup: ['In Mailchimp, open your profile, then Account & billing, then Extras, then API keys.', 'Click Create A Key and give it a name, for example "Website forms".', 'Copy the key and paste it below.'],
    setupUrl: 'https://admin.mailchimp.com/account/api/',
    credentials: [
      {
        name: 'apiKey',
        label: 'Mailchimp API key',
        required: true,
        env: 'MAILCHIMP_API_KEY',
        validate: (value) => (mailchimpDataCentre(value) ? null : 'Copy the whole key: it ends with a dash and letters such as "-us19".'),
      },
    ],
    async check(context) {
      const { data } = await api(context)('/?fields=account_name')
      return { detail: `Connected to ${typeof data.account_name === 'string' && data.account_name ? data.account_name : 'Mailchimp'}.` }
    },
    async send(args) {
      const call = api(args)
      const email = emailOf(args.mapped)
      const confirm = args.options.doubleOptIn !== false
      const wanted = confirm ? 'pending' : 'subscribed'
      const member = `/lists/${encodeURIComponent(String(args.options.audience))}/members/${createHash('md5').update(email.toLowerCase()).digest('hex')}`
      const { data } = await call(`${member}?skip_merge_validation=true`, {
        method: 'PUT',
        // `status_if_new`: a person who is in the audience keeps their status.
        body: { email_address: email, status_if_new: wanted, merge_fields: without(args.mapped, 'email') },
      })
      let status = typeof data.status === 'string' ? data.status : wanted
      // Someone who left may come back, but only by confirming it. Archived people are added again.
      if (status === 'archived' || (status === 'unsubscribed' && confirm)) {
        const again = await call(member, { method: 'PATCH', body: { status: wanted } })
        status = typeof again.data.status === 'string' ? again.data.status : wanted
      }
      const tags = texts(args.options.tags)
      if (tags.length > 0) await call(`${member}/tags`, { method: 'POST', body: { tags: tags.map((name) => ({ name, status: 'active' })) } })
      if (status === 'pending') return { detail: 'Added. Mailchimp asked the person to confirm by email.' }
      if (status === 'unsubscribed') return { detail: 'Updated. The person unsubscribed before, so Mailchimp keeps them unsubscribed.' }
      if (status === 'cleaned') return { detail: 'Updated. Mailchimp does not email this address, because earlier emails to it bounced.' }
      return { detail: 'Added to the audience.' }
    },
  }
}

// --- HubSpot -----------------------------------------------------------------------------------

/** HubSpot's API version, in the path of every call. */
const HUBSPOT_VERSION = '2026-09'

const HUBSPOT_TARGETS: FormIntegrationTarget[] = [
  EMAIL,
  { key: 'firstname', label: 'First name', kind: 'firstName' },
  { key: 'lastname', label: 'Last name', kind: 'lastName' },
  { key: 'phone', label: 'Phone number', kind: 'phone' },
  { key: 'company', label: 'Company name', kind: 'company' },
  { key: 'jobtitle', label: 'Job title', kind: 'jobTitle' },
  { key: 'website', label: 'Website URL', kind: 'website' },
  { key: 'message', label: 'Message', kind: 'message' },
]

export type HubspotIntegrationOptions = { accessToken?: string; /** For tests: a server that stands in for api.hubapi.com. */ baseUrl?: string }

export function hubspotIntegration(options: HubspotIntegrationOptions = {}): FormIntegration {
  const api = ({ credentials, fetch }: Pick<FormIntegrationContext, 'credentials' | 'fetch'>) =>
    apiOf('HubSpot', options.baseUrl ?? 'https://api.hubapi.com', { authorization: `Bearer ${credentials.accessToken}` }, fetch)
  const contacts = `/crm/objects/${HUBSPOT_VERSION}/contacts`
  return {
    type: 'hubspot',
    label: 'HubSpot',
    description: 'Create or update a contact in HubSpot.',
    values: { accessToken: options.accessToken },
    targets: HUBSPOT_TARGETS,
    loadTargets: async (context) => {
      const { data } = await api(context)(`/crm/properties/${HUBSPOT_VERSION}/contacts`)
      return rows(data.results).flatMap((property) => {
        const readOnly = (property.modificationMetadata as { readOnlyValue?: unknown } | undefined)?.readOnlyValue === true || property.calculated === true
        const internal = property.hidden === true || String(property.name).startsWith('hs_')
        return readOnly || internal ? [] : [{ key: String(property.name), label: String(property.label ?? property.name) }]
      })
    },
    setup: [
      'In HubSpot, open Settings, then Integrations, then Service Keys, and create a key. The token of an older private app works too.',
      'Allow these permissions: crm.objects.contacts.read, crm.objects.contacts.write and crm.schemas.contacts.read.',
      'Copy the key and paste it below.',
    ],
    setupUrl: 'https://app.hubspot.com/l/settings',
    credentials: [{ name: 'accessToken', label: 'HubSpot service key or private app token', required: true, env: 'HUBSPOT_ACCESS_TOKEN' }],
    async check(context) {
      await api(context)(`${contacts}?limit=1`)
      return { detail: 'Connected to HubSpot.' }
    },
    async send(args) {
      const call = api(args)
      const email = emailOf(args.mapped)
      const properties = without(args.mapped, 'email')
      // HubSpot has no partial upsert by email: update first, and create when there is no contact yet.
      const update = () => call(`${contacts}/${encodeURIComponent(email)}?idProperty=email`, { method: 'PATCH', body: { properties }, accept: [404] })
      if ((await update()).status !== 404) return { detail: 'Updated the contact.' }
      const created = await call(contacts, { method: 'POST', body: { properties: { ...properties, email } }, accept: [409] })
      if (created.status !== 409) return { detail: 'Created a contact.' }
      // Another request created it in between.
      if ((await update()).status === 404) throw new FormIntegrationError('HubSpot says this contact exists, but it could not be found by its email address.', { status: 409, retry: true })
      return { detail: 'Updated the contact.' }
    },
  }
}

// --- Brevo -------------------------------------------------------------------------------------

/** A phone number with its country code, as Brevo needs it, or null. */
export function internationalPhone(value: string): string | null {
  const plain = value.replace(/\(0\)/g, '').replace(/[\s().-]/g, '')
  return /^(\+|00)[1-9]\d{6,14}$/.test(plain) ? plain : null
}

export type BrevoIntegrationOptions = { apiKey?: string; /** For tests: a server that stands in for api.brevo.com. */ baseUrl?: string }

export function brevoIntegration(options: BrevoIntegrationOptions = {}): FormIntegration {
  const api = ({ credentials, fetch }: Pick<FormIntegrationContext, 'credentials' | 'fetch'>) => apiOf('Brevo', options.baseUrl ?? 'https://api.brevo.com/v3', { 'api-key': credentials.apiKey! }, fetch)
  return {
    type: 'brevo',
    label: 'Brevo',
    description: 'Add people to a Brevo contact list.',
    values: { apiKey: options.apiKey },
    options: [
      {
        name: 'lists',
        label: 'Contact lists',
        type: 'select',
        hasMany: true,
        required: true,
        load: async (context) => {
          const out: { label: string; value: string }[] = []
          for (let offset = 0; offset < 1000; offset += 50) {
            const { data } = await api(context)(`/contacts/lists?limit=50&offset=${offset}`)
            const page = rows(data.lists)
            out.push(...page.map((list) => ({ label: String(list.name), value: String(list.id) })))
            if (page.length < 50) break
          }
          return out
        },
      },
    ],
    targets: [EMAIL, { key: 'FIRSTNAME', label: 'First name', kind: 'firstName' }, { key: 'LASTNAME', label: 'Last name', kind: 'lastName' }, { key: 'SMS', label: 'Phone', kind: 'phone' }],
    loadTargets: async (context) => {
      const { data } = await api(context)('/contacts/attributes')
      return rows(data.attributes).flatMap((attribute) => (attribute.category === 'normal' ? [{ key: String(attribute.name), label: String(attribute.name) }] : []))
    },
    setup: ['In Brevo, open the menu with your name, then SMTP & API, then API Keys.', 'Click Generate a new API key.', 'Copy the key and paste it below.'],
    setupUrl: 'https://app.brevo.com/settings/keys/api',
    credentials: [{ name: 'apiKey', label: 'Brevo API key', required: true, env: 'BREVO_API_KEY' }],
    async check(context) {
      await api(context)('/account')
      return { detail: 'Connected to Brevo.' }
    },
    async send(args) {
      const email = emailOf(args.mapped)
      const attributes: Record<string, string> = without(args.mapped, 'email')
      let note = ''
      if (attributes.SMS !== undefined) {
        const phone = internationalPhone(attributes.SMS)
        // Brevo refuses the whole contact for a number without a country code.
        if (phone) attributes.SMS = phone
        else {
          delete attributes.SMS
          note = ' The phone number was left out: Brevo needs a country code, such as +61.'
        }
      }
      const { status } = await api(args)('/contacts', {
        method: 'POST',
        body: { email, attributes, listIds: texts(args.options.lists).map(Number).filter(Number.isInteger), updateEnabled: true },
      })
      return { detail: `${status === 201 ? 'Added to the list.' : 'Updated the contact.'}${note}` }
    },
  }
}
