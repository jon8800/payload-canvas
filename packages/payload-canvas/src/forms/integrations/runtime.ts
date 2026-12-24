// The form integrations at run time: the resolved option, kept on `config.custom`, and one send of
// one submission to one service (a delivery and "Send a test" both use it). Server only.

import type { Payload, PayloadRequest } from 'payload'

import { designAccess } from '../../plugin/access'
import { connectionOf, integrationProblems, optionsWithDefaults } from './config'
import { connectionInfo, loadConnections, type FormConnection } from './connections'
import { answerValues } from './content'
import { mappedValues, mappingTargets, resolveMapping } from './mapping'
import { guardedFetch, redact, type GuardedFetchOptions, type PrivateNetworkOption } from './request'
import {
  FormIntegrationError,
  integrationInfo,
  type FormConnectionInfo,
  type FormIntegration,
  type FormIntegrationConfig,
  type FormIntegrationContext,
  type FormIntegrationInfo,
  type FormIntegrationTarget,
  type IntegrationFormField,
  type IntegrationSubmission,
} from './types'

/** Key under `config.custom`. */
export const FORM_INTEGRATIONS_KEY = 'websiteBuilderFormIntegrations'

export type FormIntegrationsRuntime = {
  integrations: FormIntegration[]
  infos: FormIntegrationInfo[]
  /** Slugs: the forms, their submissions, the global with the keys, the delivery log. */
  slugs: { forms: string; submissions: string; settings: string; deliveries: string; attempts: string }
  settingsAccess: (args: { req: PayloadRequest }) => boolean | Promise<boolean>
  allowPrivateNetworks?: PrivateNetworkOption
  timeoutMs: number
  maxAttempts: number
  siteUrl?: string
  shouldSend?: (args: { submission: Record<string, unknown>; form: Record<string, unknown>; req: PayloadRequest }) => boolean | Promise<boolean>
  /** For tests. */
  lookup?: GuardedFetchOptions['lookup']
}

export function formIntegrationsOf(payload: { config: { custom?: Record<string, unknown> } }): FormIntegrationsRuntime | null {
  return (payload.config.custom?.[FORM_INTEGRATIONS_KEY] as FormIntegrationsRuntime | undefined) ?? null
}

/** The site's own address, for links in messages. Null when the site has none set. */
export function siteUrlOf(payload: Payload, runtime: FormIntegrationsRuntime): string | null {
  const url = runtime.siteUrl || payload.config.serverURL
  return url && URL.canParse(url) ? url : null
}

/** The settings with the keys have an access rule of their own. */
export const canOpenSettings = (req: PayloadRequest, runtime: FormIntegrationsRuntime): Promise<boolean> =>
  Promise.resolve(runtime.settingsAccess({ req })).catch(() => false)

/** The settings page of the keys, or null when this user may not open it. */
export async function settingsUrlFor(req: PayloadRequest, runtime: FormIntegrationsRuntime): Promise<string | null> {
  if (!req.user) return null
  if (!(await canOpenSettings(req, runtime))) return null
  const admin = req.payload.config.routes?.admin ?? '/admin'
  return `${admin === '/' ? '' : admin}/globals/${encodeURIComponent(runtime.slugs.settings)}`
}

/** Who may set up the integrations of forms: an admin user (or an MCP key) who may change forms. */
export async function canEditForms(req: PayloadRequest, runtime: FormIntegrationsRuntime): Promise<boolean> {
  if (!designAccess({ req })) return false
  const config = (req.payload.collections as Record<string, { config: { access: { update: (args: { req: PayloadRequest }) => unknown } } } | undefined>)[runtime.slugs.forms]?.config
  try {
    return Boolean(await config?.access.update({ req }))
  } catch {
    return false
  }
}

/** The longest time one send may take, over all its requests. */
export const deadlineMs = (runtime: Pick<FormIntegrationsRuntime, 'timeoutMs'>) => Math.min(runtime.timeoutMs * 4, 120_000)

/** Runs `work` with the checked fetch and an overall time limit. Every error comes out as a `FormIntegrationError` without secrets. */
export async function withContext<T>(
  runtime: FormIntegrationsRuntime,
  args: { credentials: Record<string, string>; options: Record<string, unknown> },
  work: (context: FormIntegrationContext) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const limit = deadlineMs(runtime)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new FormIntegrationError(`The service did not answer within ${Math.round(limit / 1000)} seconds.`, { retry: true }))
      controller.abort()
    }, limit)
  })
  const fetch = guardedFetch({ allowPrivate: runtime.allowPrivateNetworks, timeoutMs: runtime.timeoutMs, signal: controller.signal, lookup: runtime.lookup })
  try {
    const running = work({ credentials: args.credentials, options: args.options, fetch, signal: controller.signal })
    // After the time limit nobody waits for it any more.
    running.catch(() => undefined)
    return await Promise.race([running, late])
  } catch (error) {
    const known = error instanceof FormIntegrationError ? error : null
    const message = redact(error instanceof Error ? error.message : String(error), Object.values(args.credentials))
    throw new FormIntegrationError(message, { status: known?.status, retry: known?.retry ?? false, retryAfterMs: known?.retryAfterMs })
  } finally {
    clearTimeout(timer)
  }
}

/** The outcome of one send. */
export type SendOutcome =
  | { status: 'sent'; detail: string | null }
  | { status: 'skipped'; detail: string }
  | { status: 'failed'; error: string; httpStatus: number | null; retry: boolean; retryAfterMs: number | null }

const failed = (error: string): Extract<SendOutcome, { status: 'failed' }> => ({ status: 'failed', error, httpStatus: null, retry: false, retryAfterMs: null })

/** Sends one submission with one integration of the form, with the settings of this moment. Never throws. */
export async function sendSubmission(
  payload: Payload,
  runtime: FormIntegrationsRuntime,
  args: { config: FormIntegrationConfig; fields: IntegrationFormField[]; submission: IntegrationSubmission; idempotencyKey: string },
): Promise<SendOutcome> {
  const { config, fields, submission } = args
  const integration = runtime.integrations.find((item) => item.type === config.type)
  const info = runtime.infos.find((item) => item.type === config.type)
  let connections: FormConnection[]
  try {
    connections = await loadConnections(payload, runtime.slugs.settings, runtime.integrations)
  } catch (error) {
    // The database, not the settings: worth another try.
    return { ...failed(error instanceof Error ? error.message : String(error)), retry: true }
  }
  const infos = connections.map((item) => connectionInfo(item, runtime.integrations.find((other) => other.type === item.type)))
  const problems = integrationProblems(config, info, infos, fields)
  if (!integration || !info || problems.length > 0) {
    const connect = problems.some((problem) => problem.code === 'connect')
    return failed(`${problems.map((problem) => problem.message).join(' ')}${connect ? ' Connect it in the form integrations settings, then send again.' : ''}`)
  }
  // Asked at every send, "Send again" too: without the tick this person's answers go nowhere.
  const box = config.onlyIf ? submission.answers.find((answer) => answer.name === config.onlyIf) : null
  if (config.onlyIf && box?.raw !== true) return { status: 'skipped', detail: `"${box?.label ?? config.onlyIf}" was not ticked.` }
  const connection = connectionOf(config, info, connections)
  const targets = mappingTargets(info.targets, config.mapping)
  const mapped = mappedValues(resolveMapping(targets, fields, config.mapping), answerValues(submission.answers))
  const empty = targets.find((target) => target.required && !mapped[target.key])
  if (empty) return { status: 'skipped', detail: `The answer has no ${empty.label.toLowerCase()}.` }
  try {
    const result = await withContext(runtime, { credentials: connection?.values ?? {}, options: optionsWithDefaults(info, config.options) }, async (context) =>
      integration.send({ ...context, submission, mapped, idempotencyKey: args.idempotencyKey }),
    )
    const secrets = Object.values(connection?.values ?? {})
    if (result?.skipped) return { status: 'skipped', detail: redact(result.skipped, secrets) }
    return { status: 'sent', detail: result?.detail ? redact(result.detail, secrets) : null }
  } catch (error) {
    const known = error as FormIntegrationError
    return { status: 'failed', error: known.message.slice(0, 1000), httpStatus: known.status, retry: known.retry, retryAfterMs: known.retryAfterMs }
  }
}

/** Reads the choices of an option or the fields of a service, or checks a connection. */
export async function askService(
  payload: Payload,
  runtime: FormIntegrationsRuntime,
  args: { type: string; connection?: string; options?: Record<string, unknown>; want: { option: string } | 'targets' | 'check' },
): Promise<{ choices?: Array<{ label: string; value: string }>; targets?: FormIntegrationTarget[]; detail?: string }> {
  const integration = runtime.integrations.find((item) => item.type === args.type)
  if (!integration) throw new FormIntegrationError(`This site has no integration "${args.type}".`)
  const info = integrationInfo(integration)
  const connections = await loadConnections(payload, runtime.slugs.settings, runtime.integrations)
  const connection = connectionOf({ type: args.type, connection: args.connection }, info, connections)
  if (!connection) throw new FormIntegrationError(`${integration.label} is not connected.`)
  if (!connectionInfo(connection, integration).ready) throw new FormIntegrationError(`The connection "${connection.name}" has no working key.`)
  return withContext(runtime, { credentials: connection.values, options: optionsWithDefaults(info, args.options) }, async (context) => {
    if (args.want === 'targets') return { targets: (await integration.loadTargets?.(context)) ?? [] }
    if (args.want === 'check') return { detail: (await integration.check?.(context))?.detail ?? 'The connection works.' }
    const name = args.want.option
    return { choices: (await integration.options?.find((option) => option.name === name)?.load?.(context)) ?? [] }
  })
}

export async function connectionInfos(payload: Payload, runtime: FormIntegrationsRuntime): Promise<FormConnectionInfo[]> {
  const connections = await loadConnections(payload, runtime.slugs.settings, runtime.integrations)
  return connections.map((item) => connectionInfo(item, runtime.integrations.find((other) => other.type === item.type)))
}
