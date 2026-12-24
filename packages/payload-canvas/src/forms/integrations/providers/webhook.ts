// Webhook: posts each submission as JSON to any address (Zapier, Make, n8n, a site's own server).
// A saved webhook (a connection) holds the address, a signing secret and extra headers together, so
// secret headers only ever go to the address the admin saved them with. Signed as in the Standard
// Webhooks spec (https://github.com/standard-webhooks/standard-webhooks): `webhook-id`,
// `webhook-timestamp` and `webhook-signature: v1,<base64 HMAC-SHA256 of "id.timestamp.body">`.

import { createHmac } from 'node:crypto'

import { FormIntegrationError, integrationError, type FormIntegration, type IntegrationSubmission } from '../types'

/** The key bytes of a signing secret: base64 after `whsec_`, else the text itself. */
const keyOf = (secret: string) => (secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8'))

/** The `webhook-signature` header of a body. */
export function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  return `v1,${createHmac('sha256', keyOf(secret)).update(`${id}.${timestamp}.${body}`).digest('base64')}`
}

const RESERVED = /^(host|content-length|content-type|connection|transfer-encoding|webhook-.*)$/i

/** The extra headers, one "Name: value" per line. Throws a readable error for a bad line. */
export function parseHeaders(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of (text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const at = line.indexOf(':')
    const name = line.slice(0, at).trim()
    const value = line.slice(at + 1).trim()
    if (at < 1 || !/^[\w!#$%&'*+.^`|~-]+$/.test(name) || !value) throw new Error('Write one header per line, as "Name: value".')
    if (/[^\t\x20-\x7e]/.test(value)) throw new Error(`The header "${name}" may only hold plain characters.`)
    if (RESERVED.test(name)) throw new Error(`The header "${name}" is set by the sender. Leave it out.`)
    out[name] = value
  }
  return out
}

/** The JSON a webhook gets. */
export function webhookBody(submission: IntegrationSubmission, id: string): Record<string, unknown> {
  return {
    event: 'form.submitted',
    id,
    test: submission.test,
    createdAt: submission.createdAt,
    form: submission.form,
    submission: { id: submission.id, url: submission.adminUrl },
    page: submission.pageUrl,
    answers: Object.fromEntries(submission.answers.map((answer) => [answer.name, answer.raw])),
    fields: submission.answers.map(({ name, label, type, value }) => ({ name, label, type, value })),
    files: submission.files,
  }
}

const addressProblem = (value: string) => (/^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value) ? null : 'Paste the whole address. It starts with https://.')

export type WebhookIntegrationOptions = { url?: string; secret?: string; headers?: Record<string, string>; now?: () => number }

export function webhookIntegration(options: WebhookIntegrationOptions = {}): FormIntegration {
  return {
    type: 'webhook',
    label: 'Webhook',
    description: 'Send answers to Zapier, Make, n8n or any web address.',
    values: { url: options.url, secret: options.secret, headers: options.headers ? Object.entries(options.headers).map(([name, value]) => `${name}: ${value}`).join('\n') : undefined },
    options: [
      {
        name: 'url',
        label: 'Web address',
        type: 'url',
        required: true,
        withoutConnection: true,
        placeholder: 'https://hooks.zapier.com/…',
        description: 'Zapier, Make and n8n give you this address when you add a webhook trigger.',
      },
    ],
    setup: ['Save a webhook here when the receiver checks a signature or needs its own headers. For Zapier, Make and n8n you can paste the address in the form instead.'],
    credentials: [
      { name: 'url', label: 'Web address', secret: false, placeholder: 'https://', description: 'The address that gets the answers.', validate: addressProblem },
      { name: 'secret', label: 'Signing secret', generate: true, description: 'The receiver checks with it that a request comes from this site. Copy it there before you save.' },
      {
        name: 'headers',
        label: 'Extra headers',
        multiline: true,
        placeholder: 'Authorization: Bearer …',
        description: 'One per line, as "Name: value".',
        validate: (value) => {
          try {
            parseHeaders(value)
            return null
          } catch (error) {
            return (error as Error).message
          }
        },
      },
    ],
    async send({ submission, options: chosen, credentials, idempotencyKey, fetch }) {
      const url = credentials.url || (typeof chosen.url === 'string' ? chosen.url.trim() : '')
      if (!url) throw new FormIntegrationError('The webhook has no web address.', { retry: false })
      const body = JSON.stringify(webhookBody(submission, idempotencyKey))
      const timestamp = Math.floor((options.now?.() ?? Date.now()) / 1000)
      const response = await fetch(url, {
        method: 'POST',
        body,
        headers: {
          ...parseHeaders(credentials.headers),
          'content-type': 'application/json',
          'webhook-id': idempotencyKey,
          'webhook-timestamp': String(timestamp),
          ...(credentials.secret ? { 'webhook-signature': signWebhook(credentials.secret, idempotencyKey, timestamp, body) } : {}),
        },
      })
      if (!response.ok) throw await integrationError(new URL(url).hostname, response)
      return { detail: `${new URL(url).hostname} accepted it (${response.status}).` }
    },
  }
}
