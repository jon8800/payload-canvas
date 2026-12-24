// The "Form integrations" global: the keys and addresses of the services forms send to. Server only.
//
// - One JSON column, `connections`: `[{ id, type, name, values }]`. A site can add its own service
//   without a change to the database.
// - Values are encrypted as the AI keys are (ai/settings/secret.ts), with a label of their own.
//   Reads never return a secret value: the afterRead hook leaves only its status ("set, ends in …4f2a").
// - Credentials from code (`values`) or the server environment (`env`) make a connection of their
//   own, with the id "server".

import { ValidationError, type GlobalAfterReadHook, type GlobalBeforeChangeHook, type GlobalConfig, type Payload, type PayloadRequest } from 'payload'

import { keyStatusOf, nextStoredKey } from '../../ai/settings'
import { openSecret } from '../../ai/settings/secret'
import type { AiKeyStatus } from '../../ai/settings/shared'
import { createId } from '../../core/ids'
import { isPlainObject } from '../../core/plainObject'
import { FormIntegrationError, integrationInfo, SERVER_CONNECTION, type FormConnectionInfo, type FormIntegration, type FormIntegrationInfo } from './types'

export const DEFAULT_FORM_INTEGRATIONS_SLUG = 'builder-form-integrations'
/** The label the values are sealed with. */
export const CONNECTION_SECRET_LABEL = 'payload-canvas form-integrations credential v1'
const FIELD_COMPONENT = 'payload-canvas/client#FormConnectionsField'
const MAX_CONNECTIONS = 100

/** A connection as reads return it: plain values, and the status of the secret ones. */
export type FormConnectionView = { id: string; type: string; name: string; values: Record<string, string>; status: Record<string, AiKeyStatus> }

/** `admin.custom.formConnections` of the field. */
export type FormConnectionsCustom = {
  integrations: FormIntegrationInfo[]
  /** Services whose credentials the server has already. */
  server: string[]
  /** Path of the endpoints, with the API route. */
  endpoint: string
}

/** A connection with its values, for the server. */
export type FormConnection = { id: string; type: string; name: string; values: Record<string, string>; unreadable: boolean }

type StoredConnection = { id: string; type: string; name: string; values: Record<string, string> }

const storedList = (value: unknown): StoredConnection[] =>
  (Array.isArray(value) ? value : []).flatMap((row) =>
    isPlainObject(row) && typeof row.id === 'string' && typeof row.type === 'string'
      ? [{ id: row.id, type: row.type, name: typeof row.name === 'string' ? row.name : '', values: isPlainObject(row.values) ? (row.values as Record<string, string>) : {} }]
      : [],
  )

const isSecret = (credential: { secret?: boolean }) => credential.secret !== false

/**
 * The connections to store. A new secret value replaces the stored one, `null` clears it, a value
 * left out stays. Throws the first problem in plain words.
 */
export function nextConnections(incoming: unknown, stored: unknown, integrations: readonly FormIntegration[], secret: string): StoredConnection[] {
  if (incoming === undefined) return storedList(stored)
  if (incoming === null) return []
  if (!Array.isArray(incoming)) throw new Error('Connections must be a list.')
  if (incoming.length > MAX_CONNECTIONS) throw new Error(`At most ${MAX_CONNECTIONS} connections.`)
  const before = new Map(storedList(stored).map((row) => [row.id, row]))
  const used = new Set<string>([SERVER_CONNECTION])
  return incoming.map((row) => {
    if (!isPlainObject(row) || typeof row.type !== 'string') throw new Error('Each connection needs a service.')
    const id = typeof row.id === 'string' && /^[\w-]{1,60}$/.test(row.id) && !used.has(row.id) ? row.id : createId()
    used.add(id)
    const old = before.get(id)
    const integration = integrations.find((item) => item.type === row.type)
    // A service the site no longer has: its connection stays as it was.
    if (!integration) {
      if (old && old.type === row.type) return old
      throw new Error(`This site has no integration "${row.type}".`)
    }
    const name = (typeof row.name === 'string' ? row.name.trim() : '').slice(0, 100) || integration.label
    const given = isPlainObject(row.values) ? row.values : {}
    const kept = old?.type === row.type ? old.values : {}
    const values: Record<string, string> = {}
    for (const credential of integration.credentials ?? []) {
      const raw = given[credential.name]
      const say = (message: string) => new Error(`${name}: ${message}`)
      if (typeof raw === 'string' && raw.trim()) {
        const problem = credential.validate?.(raw.trim())
        if (problem) throw say(problem)
      }
      if (!isSecret(credential)) {
        const value = raw === undefined ? (kept[credential.name] ?? '') : typeof raw === 'string' ? raw.trim().slice(0, 2000) : ''
        if (value) values[credential.name] = value
        else if (credential.required) throw say(`fill in "${credential.label}".`)
        continue
      }
      let next: string | null
      try {
        next = nextStoredKey(raw, kept[credential.name], secret, { label: CONNECTION_SECRET_LABEL, multiline: credential.multiline })
      } catch (error) {
        throw say(error instanceof Error ? error.message : String(error))
      }
      if (next) values[credential.name] = next
      else if (credential.required) throw say(`fill in "${credential.label}".`)
    }
    if (integration.type === 'webhook' && !values.url) throw new Error(`${name}: fill in "Web address".`)
    return { id, type: row.type, name, values }
  })
}

/** The connections as the admin may see them. */
export function connectionViews(stored: unknown, integrations: readonly FormIntegration[], secret: string): FormConnectionView[] {
  return storedList(stored).map(({ id, type, name, values }) => {
    const view: FormConnectionView = { id, type, name, values: {}, status: {} }
    for (const credential of integrations.find((item) => item.type === type)?.credentials ?? []) {
      const value = values[credential.name]
      if (!isSecret(credential)) {
        if (value) view.values[credential.name] = value
        continue
      }
      const status = keyStatusOf(value, secret, CONNECTION_SECRET_LABEL)
      view.status[credential.name] = status.state === 'set' && credential.multiline ? { state: 'set', last4: null } : status
    }
    return view
  })
}

/** The connection of the credentials the server has (code, then environment), or null when a needed one is missing. */
export function serverConnection(integration: FormIntegration, env: Record<string, string | undefined> = process.env): FormConnection | null {
  const values: Record<string, string> = {}
  for (const credential of integration.credentials ?? []) {
    const value = integration.values?.[credential.name]?.trim() || (credential.env ? env[credential.env]?.trim() : '')
    if (value) values[credential.name] = value
    else if (credential.required) return null
  }
  // A signing secret alone has no address to go to.
  if (Object.keys(values).length === 0 || (integration.type === 'webhook' && !values.url)) return null
  return { id: SERVER_CONNECTION, type: integration.type, name: 'Set on the server', values, unreadable: false }
}

export type FormConnectionsGlobalOptions = {
  slug: string
  integrations: readonly FormIntegration[]
  access: (args: { req: PayloadRequest }) => boolean | Promise<boolean>
  admin?: GlobalConfig['admin']
  endpoint: string
}

export function formConnectionsGlobal(options: FormConnectionsGlobalOptions): GlobalConfig {
  const { integrations } = options
  const write: GlobalBeforeChangeHook = ({ data, originalDoc, req, global }) => {
    try {
      return { ...data, connections: nextConnections(data?.connections, (originalDoc as Record<string, unknown> | undefined)?.connections, integrations, req.payload.secret) }
    } catch (error) {
      throw new ValidationError({ global: global.slug, errors: [{ path: 'connections', message: error instanceof Error ? error.message : String(error) }], req })
    }
  }
  const hide: GlobalAfterReadHook = ({ doc, req }) => ({ ...doc, connections: connectionViews(doc?.connections, integrations, req.payload.secret) })
  return {
    slug: options.slug,
    label: 'Form integrations',
    // Keys never go through GraphQL.
    graphQL: false,
    access: { read: options.access, update: options.access },
    admin: {
      description: 'Connect the services your forms send answers to. Then choose them in a form, under Integrations.',
      ...options.admin,
    },
    hooks: { beforeChange: [write], afterRead: [hide] },
    fields: [
      {
        name: 'connections',
        type: 'json',
        label: 'Connections',
        admin: {
          components: { Field: FIELD_COMPONENT },
          custom: {
            formConnections: {
              integrations: integrations.filter((item) => (item.credentials ?? []).length > 0).map(integrationInfo),
              server: integrations.filter((item) => serverConnection(item)).map((item) => item.type),
              endpoint: options.endpoint,
            } satisfies FormConnectionsCustom,
          },
        },
      },
    ],
  }
}

/** Every connection with its values: the server's own, then the admin's. Read from the database, without hooks. Throws when the database does not answer. */
export async function loadConnections(payload: Payload, slug: string, integrations: readonly FormIntegration[]): Promise<FormConnection[]> {
  const own = integrations.flatMap((integration) => serverConnection(integration) ?? [])
  let stored: StoredConnection[]
  try {
    const row = (await payload.db.findGlobal({ slug })) as Record<string, unknown> | null | undefined
    stored = storedList(row?.connections)
  } catch (error) {
    payload.logger.warn({ err: error }, `website builder: could not read the form integrations ("${slug}").`)
    // Never an empty list: that would read as "not connected" and end every waiting delivery.
    throw new FormIntegrationError('The form integrations settings could not be read. Try again in a moment.', { retry: true })
  }
  return [
    ...own,
    ...stored.flatMap(({ id, type, name, values }) => {
      const integration = integrations.find((item) => item.type === type)
      if (!integration) return []
      const out: FormConnection = { id, type, name, values: {}, unreadable: false }
      for (const credential of integration.credentials ?? []) {
        const value = values[credential.name]
        if (!value) continue
        const plain = isSecret(credential) ? openSecret(value, payload.secret, CONNECTION_SECRET_LABEL) : value
        if (plain === null) out.unreadable = true
        else out.values[credential.name] = plain
      }
      return [out]
    }),
  ]
}

/** What the browser may know of a connection. */
export function connectionInfo(connection: FormConnection, integration: FormIntegration | undefined): FormConnectionInfo {
  const complete = (integration?.credentials ?? []).every((credential) => !credential.required || Boolean(connection.values[credential.name]))
  return { id: connection.id, type: connection.type, name: connection.name, ready: complete && !connection.unreadable }
}
