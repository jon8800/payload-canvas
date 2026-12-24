// `websiteBuilder({ forms: { integrations } })`: sends each submission to other services (Slack,
// Mailchimp, a webhook). On with the built-in services whenever `forms` is set; `false` turns it
// off. Adds to the config, before the rest of the plugin reads it: the `integrations` field on the
// forms, the global with the keys, the delivery log (two hidden collections), the submissions
// hooks and the log on the submissions admin, and the endpoints.

import type { CollectionConfig, Config, Field, GlobalConfig, PayloadRequest } from 'payload'

import { normalizeIntegrations } from '../forms/integrations/config'
import { DEFAULT_FORM_INTEGRATIONS_SLUG, formConnectionsGlobal } from '../forms/integrations/connections'
import {
  DEFAULT_ATTEMPTS_SLUG,
  DEFAULT_DELIVERIES_SLUG,
  deleteDeliveries,
  deliveryCollections,
  isRunningServer,
  queueDeliveries,
  startDeliveryWorker,
} from '../forms/integrations/deliveries'
import { formIntegrationEndpoints } from '../forms/integrations/endpoints'
import { builtInFormIntegrations } from '../forms/integrations/providers'
import type { PrivateNetworkOption } from '../forms/integrations/request'
import { FORM_INTEGRATIONS_KEY, type FormIntegrationsRuntime } from '../forms/integrations/runtime'
import { FORM_INTEGRATIONS_PATH } from '../forms/integrations/shared'
import { FORM_INTEGRATIONS_FIELD, FORM_INTEGRATIONS_MARKER, integrationInfo, type FormIntegration, type FormIntegrationInfo } from '../forms/integrations/types'
import { SUBMISSION_ANSWERS_FIELD, SUBMISSION_READ_FIELD, SUBMISSION_SUMMARY_FIELD } from '../forms/submissionsAdmin'
import { designAccess, isAdminUser } from './access'
import { hasFieldNamed, type FormsOptions } from './forms'

export type FormIntegrationsOptions = {
  /**
   * The services editors can choose. Default: Slack, Discord, Mailchimp, Brevo, HubSpot and
   * Webhook. A list replaces them; a function gets them and returns the list, e.g.
   * `(builtIn) => [...builtIn, myCrm]`.
   */
  providers?: FormIntegration[] | ((builtIn: FormIntegration[]) => FormIntegration[])
  /** The global where an admin adds the keys. `access`: who may open it (default: every admin user). */
  settings?: { slug?: string; access?: (args: { req: PayloadRequest }) => boolean | Promise<boolean>; admin?: GlobalConfig['admin'] }
  /** Slugs of the two hidden collections of the delivery log. */
  deliveries?: { slug?: string; attemptsSlug?: string }
  /**
   * Webhook addresses inside a private network are refused. `true` allows all of them, a list only
   * these host names. They may also use http.
   */
  allowPrivateNetworks?: PrivateNetworkOption
  /** Longest wait for one request to a service. Default 10 seconds. */
  timeoutMs?: number
  /** Tries of one delivery before it counts as failed. Default 6 (over about 8 hours). */
  maxAttempts?: number
  /** The site's address for links in messages. Default: Payload's `serverURL`. */
  siteUrl?: string
  /** Return false to send a submission nowhere, for example one your own check marked as spam. */
  shouldSend?: FormIntegrationsRuntime['shouldSend']
}

/** The addresses and settings are for staff: the forms collection itself is often public. */
const staff = ({ req }: { req: PayloadRequest }) => designAccess({ req })

/** The field on the submissions collection that shows the log (a `ui` field). */
export const SUBMISSION_DELIVERIES_FIELD = 'integrationDeliveries'

/** The integrations of a form, as one JSON field: services of a site need no change to the database. */
export function formIntegrationsField(infos: readonly FormIntegrationInfo[]): Field {
  return {
    name: FORM_INTEGRATIONS_FIELD,
    type: 'json',
    label: 'Integrations',
    access: { read: staff, create: staff, update: staff },
    validate: (value: unknown) => {
      const result = normalizeIntegrations(value, infos)
      return result.ok ? true : result.error
    },
    hooks: {
      beforeChange: [
        ({ value }) => {
          if (value === undefined || value === null) return value
          const result = normalizeIntegrations(value, infos)
          return result.ok ? result.list : value
        },
      ],
    },
    admin: {
      components: { Field: 'payload-canvas/client#FormIntegrationsField' },
      custom: { [FORM_INTEGRATIONS_MARKER]: true },
      description: 'Where the form sends each answer: [{ type, options, connection?, mapping?, onlyIf? }]. Types: ' + infos.map((info) => info.type).join(', ') + '. Never holds a key.',
    },
  } as Field
}

const nameOf = (field: Field): string | null => ('name' in field && typeof field.name === 'string' ? field.name : null)

function submissionsWithLog(collection: CollectionConfig): CollectionConfig {
  const log: Field = {
    name: SUBMISSION_DELIVERIES_FIELD,
    type: 'ui',
    label: 'Sent to',
    admin: { components: { Field: 'payload-canvas/rsc#SubmissionDeliveries', Cell: 'payload-canvas/rsc#SubmissionDeliveriesCell' } },
  }
  const after = collection.fields.findIndex((field) => nameOf(field) === SUBMISSION_ANSWERS_FIELD)
  const fields = after < 0 ? [...collection.fields, log] : [...collection.fields.slice(0, after + 1), log, ...collection.fields.slice(after + 1)]
  // The submissions list of `formSubmissionsAdmin` gets the column. A list the site arranged itself stays.
  const columns = collection.admin?.defaultColumns
  const at = columns?.includes(SUBMISSION_SUMMARY_FIELD) && !columns.includes(SUBMISSION_DELIVERIES_FIELD) ? columns.indexOf(SUBMISSION_READ_FIELD) : -1
  return {
    ...collection,
    fields,
    ...(columns && at >= 0 ? { admin: { ...collection.admin, defaultColumns: [...columns.slice(0, at), SUBMISSION_DELIVERIES_FIELD, ...columns.slice(at)] } } : {}),
    hooks: {
      ...collection.hooks,
      afterChange: [...(collection.hooks?.afterChange ?? []), queueDeliveries()],
      afterDelete: [...(collection.hooks?.afterDelete ?? []), deleteDeliveries()],
    },
  }
}

/** The services of the option, checked. */
function resolveProviders(option: FormIntegrationsOptions['providers']): FormIntegration[] {
  const builtIn = builtInFormIntegrations()
  const list = typeof option === 'function' ? option(builtIn) : (option ?? builtIn)
  for (const [index, item] of list.entries()) {
    if (!/^[A-Za-z][\w-]*$/.test(item.type)) throw new Error(`[websiteBuilder] \`forms.integrations\`: "${item.type}" is not a valid type. Use letters, digits and "-".`)
    if (list.findIndex((other) => other.type === item.type) !== index) throw new Error(`[websiteBuilder] \`forms.integrations\` has two integrations of the type "${item.type}".`)
  }
  return list
}

/** The config with the form integrations, and the slug of their global. The same config when they are off. */
export function withFormIntegrations(config: Config, forms: FormsOptions | boolean | undefined): { config: Config; globalSlug: string | null } {
  const off = { config, globalSlug: null }
  if (!forms) return off
  const option = forms === true ? undefined : forms.integrations
  if (option === false) return off
  const options = option === true || option === undefined ? {} : option
  const formsSlug = (forms === true ? undefined : forms.collection) ?? 'forms'
  const collections = config.collections ?? []
  const source = collections.find((collection) => collection.slug === formsSlug)
  const submissions = collections.find((collection) => hasFieldNamed(collection.fields, 'submissionData') && hasFieldNamed(collection.fields, 'form'))
  // A missing forms collection is reported by `resolveForms`.
  if (!source || !submissions) return off
  const integrations = resolveProviders(options.providers)
  if (integrations.length === 0) return off
  if (hasFieldNamed(source.fields, FORM_INTEGRATIONS_FIELD)) {
    // On by default: a site that has such a field already keeps working after an update.
    if (option === undefined) {
      console.warn(`[websiteBuilder] Form integrations are off: "${formsSlug}" has a field named "${FORM_INTEGRATIONS_FIELD}" already. Rename it to use them, or set \`forms: { integrations: false }\` to hide this message.`)
      return off
    }
    throw new Error(`[websiteBuilder] "${formsSlug}" has a field named "${FORM_INTEGRATIONS_FIELD}" already. The form integrations need this name: rename your field, or set \`forms: { integrations: false }\`.`)
  }
  const slugs: FormIntegrationsRuntime['slugs'] = {
    forms: formsSlug,
    submissions: submissions.slug,
    settings: options.settings?.slug ?? DEFAULT_FORM_INTEGRATIONS_SLUG,
    deliveries: options.deliveries?.slug ?? DEFAULT_DELIVERIES_SLUG,
    attempts: options.deliveries?.attemptsSlug ?? DEFAULT_ATTEMPTS_SLUG,
  }
  for (const slug of [slugs.deliveries, slugs.attempts]) {
    if (collections.some((collection) => collection.slug === slug)) throw new Error(`[websiteBuilder] A collection named "${slug}" already exists. Set \`forms.integrations.deliveries\` to other slugs.`)
  }
  if ((config.globals ?? []).some((global) => global.slug === slugs.settings)) {
    throw new Error(`[websiteBuilder] A global named "${slugs.settings}" already exists. Set \`forms.integrations.settings.slug\` to another name.`)
  }
  const infos = integrations.map(integrationInfo)
  const settingsAccess = options.settings?.access ?? isAdminUser
  const runtime: FormIntegrationsRuntime = {
    integrations,
    infos,
    slugs,
    settingsAccess,
    allowPrivateNetworks: options.allowPrivateNetworks,
    timeoutMs: Math.min(Math.max(options.timeoutMs ?? 10_000, 1000), 60_000),
    maxAttempts: Math.max(1, Math.floor(options.maxAttempts ?? 6)),
    ...(options.siteUrl ? { siteUrl: options.siteUrl } : {}),
    ...(options.shouldSend ? { shouldSend: options.shouldSend } : {}),
  }
  const group = source.admin?.group
  return {
    globalSlug: slugs.settings,
    config: {
      ...config,
      collections: [
        ...collections.map((collection) => {
          const next = collection === source ? { ...collection, fields: [...collection.fields, formIntegrationsField(infos)] } : collection
          return collection === submissions ? submissionsWithLog(next) : next
        }),
        ...deliveryCollections(slugs),
      ],
      globals: [
        ...(config.globals ?? []),
        formConnectionsGlobal({
          slug: slugs.settings,
          integrations,
          access: settingsAccess,
          // Next to the forms in the admin's menu.
          admin: { ...(group ? { group } : {}), ...options.settings?.admin },
          endpoint: `${config.routes?.api ?? '/api'}${FORM_INTEGRATIONS_PATH}`,
        }),
      ],
      endpoints: [...(config.endpoints ?? []), ...formIntegrationEndpoints()],
      custom: { ...config.custom, [FORM_INTEGRATIONS_KEY]: runtime },
      onInit: async (payload) => {
        await config.onInit?.(payload)
        if (isRunningServer()) startDeliveryWorker(payload)
      },
    },
  }
}
