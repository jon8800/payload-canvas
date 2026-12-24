// The built-in services. Server only (signing uses Node's crypto).

import type { FormIntegration } from '../types'
import { discordIntegration, slackIntegration } from './chat'
import { brevoIntegration, hubspotIntegration, mailchimpIntegration } from './contacts'
import { webhookIntegration } from './webhook'

export { discordIntegration, slackIntegration, type DiscordIntegrationOptions, type SlackIntegrationOptions } from './chat'
export {
  brevoIntegration,
  hubspotIntegration,
  mailchimpIntegration,
  type BrevoIntegrationOptions,
  type HubspotIntegrationOptions,
  type MailchimpIntegrationOptions,
} from './contacts'
export { signWebhook, webhookIntegration, type WebhookIntegrationOptions } from './webhook'

/** Every built-in service, in the order of the "Add integration" list. */
export const builtInFormIntegrations = (): FormIntegration[] => [
  slackIntegration(),
  discordIntegration(),
  mailchimpIntegration(),
  brevoIntegration(),
  hubspotIntegration(),
  webhookIntegration(),
]
