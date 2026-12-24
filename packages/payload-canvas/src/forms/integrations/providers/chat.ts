// Slack and Discord: a message in a channel for each submission, through an incoming webhook. The
// webhook's address is the key (anyone who has it can post), so it is a credential.
// https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/
// https://docs.discord.com/developers/resources/webhook#execute-webhook

import { mergeTags } from '../../mergeTags'
import { FormIntegrationError, integrationError, type FormIntegration, type FormIntegrationOption, type FormIntegrationSendArgs, type IntegrationAnswer } from '../types'

const cut = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value)

const MESSAGE_OPTIONS: FormIntegrationOption[] = [
  {
    name: 'message',
    label: 'First line',
    type: 'text',
    mergeTags: true,
    placeholder: 'New answer to the form',
  },
  { name: 'answers', label: 'Show every answer', type: 'checkbox', defaultValue: true },
]

function messageOf({ submission, options }: Pick<FormIntegrationSendArgs, 'submission' | 'options'>): { line: string; answers: IntegrationAnswer[] } {
  const own = typeof options.message === 'string' ? mergeTags(options.message, submission.answers, { html: false, extra: { formTitle: submission.form.title } }).trim() : ''
  const line = own || `New answer to ${submission.form.title}`
  return { line: submission.test ? `Test: ${line}` : line, answers: options.answers === false ? [] : submission.answers.filter((answer) => answer.value.trim() !== '') }
}

/** The same address on a test server (`baseUrl`). */
const at = (url: string, baseUrl: string | undefined) => {
  if (!baseUrl) return url
  const { pathname, search } = new URL(url)
  return `${baseUrl.replace(/\/$/, '')}${pathname}${search}`
}

// --- Slack -------------------------------------------------------------------------------------

/** Slack's three control characters. Escaped, an answer such as `<!channel>` is only text. */
export const slackText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const slackLink = (url: string, label: string) => `<${slackText(url).replace(/\|/g, '%7C')}|${slackText(label).replace(/\|/g, '/')}>`

/** The message of a submission as Slack blocks. Exported for the tests. */
export function slackMessage(args: Pick<FormIntegrationSendArgs, 'submission' | 'options'>): Record<string, unknown> {
  const { submission } = args
  const { line, answers } = messageOf(args)
  const files = new Map(submission.files.map((file) => [file.field, submission.files.filter((item) => item.field === file.field)]))
  // Sections of at most 3000 characters.
  const sections: string[] = [`*${slackText(cut(line, 1000)).replace(/\*/g, '')}*`]
  for (const answer of answers) {
    const linked = files.get(answer.name)
    const value = linked
      ? linked.map((file) => slackLink(file.url, file.name)).join('\n')
      : answer.type === 'email' && /^[^\s<>|]+@[^\s<>|]+$/.test(answer.value)
        ? slackLink(`mailto:${answer.value}`, answer.value)
        : slackText(cut(answer.value, 1200))
    const text = `*${slackText(cut(answer.label, 200))}*\n${value}`
    const last = sections.length - 1
    if (last > 0 && sections[last]!.length + text.length < 2900) sections[last] += `\n\n${text}`
    else sections.push(cut(text, 2990))
  }
  const links = [submission.adminUrl ? slackLink(submission.adminUrl, 'Open in the admin') : '', submission.pageUrl ? `Sent from ${slackLink(submission.pageUrl, cut(submission.pageUrl, 200))}` : ''].filter(Boolean)
  return {
    text: slackText(cut(line, 1000)),
    // `verbatim`: names such as @here in an answer notify nobody.
    blocks: [
      ...sections.slice(0, 45).map((text) => ({ type: 'section', text: { type: 'mrkdwn', text, verbatim: true } })),
      ...(links.length > 0 ? [{ type: 'context', elements: [{ type: 'mrkdwn', text: links.join('  ·  '), verbatim: true }] }] : []),
    ],
  }
}

const SLACK_ERRORS: Record<string, string> = {
  no_service: 'This Slack address no longer works. It was removed or turned off in Slack. Make a new one and replace it in the form integrations settings.',
  no_active_hooks: 'This Slack address is turned off in Slack.',
  no_team: 'The Slack workspace of this address does not exist any more.',
  invalid_token: 'This Slack address is not valid. Copy the whole address again.',
  channel_not_found: 'The Slack channel was removed.',
  channel_is_archived: 'The Slack channel is archived.',
  action_prohibited: 'An admin of the Slack workspace blocked this app from posting.',
  posting_to_general_channel_denied: 'The Slack workspace does not let this app post in this channel.',
}

export type SlackIntegrationOptions = { webhookUrl?: string; /** For tests: a server that stands in for hooks.slack.com. */ baseUrl?: string }

export function slackIntegration(options: SlackIntegrationOptions = {}): FormIntegration {
  return {
    type: 'slack',
    label: 'Slack',
    description: 'Post each answer in a Slack channel.',
    values: { webhookUrl: options.webhookUrl },
    options: MESSAGE_OPTIONS,
    setup: [
      'Open api.slack.com/apps, click Create New App and choose your workspace.',
      'Open Incoming Webhooks and turn it on.',
      'Click Add New Webhook to Workspace and choose the channel.',
      'Copy the webhook address and paste it below.',
    ],
    setupUrl: 'https://api.slack.com/apps?new_app=1',
    credentials: [
      {
        name: 'webhookUrl',
        label: 'Slack webhook address',
        required: true,
        env: 'SLACK_WEBHOOK_URL',
        placeholder: 'https://hooks.slack.com/services/…',
        validate: (value) => (/^https:\/\/hooks\.slack(-gov)?\.com\/\S+$/.test(value) ? null : 'A Slack webhook address starts with https://hooks.slack.com/.'),
      },
    ],
    async send(args) {
      const response = await args.fetch(at(args.credentials.webhookUrl!, options.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(slackMessage(args)),
      })
      if (response.ok) return { detail: 'Posted in Slack.' }
      const code = (await response.clone().text()).trim()
      const known = SLACK_ERRORS[code]
      if (known) throw new FormIntegrationError(`${known} (${code})`, { status: response.status, retry: false })
      throw await integrationError('Slack', response)
    },
  }
}

// --- Discord -----------------------------------------------------------------------------------

/** Text that is no masked link (`[text](address)`) in Discord. */
const discordText = (value: string) => value.replace(/([\\[\]])/g, '\\$1')

/** The message of a submission for Discord: at most 25 fields and 6000 characters. */
export function discordMessage(args: Pick<FormIntegrationSendArgs, 'submission' | 'options'>): Record<string, unknown> {
  const { submission } = args
  const { line, answers } = messageOf(args)
  const fields: Array<{ name: string; value: string }> = []
  let left = 5000
  for (const answer of answers) {
    const links = submission.files.filter((file) => file.field === answer.name)
    const value = links.length > 0 ? links.map((file) => `[${discordText(file.name)}](${file.url})`).join('\n') : discordText(answer.value)
    const field = { name: cut(discordText(answer.label), 256), value: cut(value, 1024) }
    left -= field.name.length + field.value.length
    if (left < 0 || fields.length >= (answers.length > 25 ? 24 : 25)) {
      fields.push({ name: 'More answers', value: submission.adminUrl ? `[Open in the admin](${submission.adminUrl})` : 'Open the submission in the admin.' })
      break
    }
    fields.push(field)
  }
  return {
    content: cut(line, 2000),
    // Nobody is notified by an answer that holds @everyone.
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: cut(submission.form.title, 256),
        ...(submission.adminUrl ? { url: submission.adminUrl } : {}),
        ...(fields.length > 0 ? { fields } : {}),
        timestamp: submission.createdAt,
      },
    ],
  }
}

export type DiscordIntegrationOptions = { webhookUrl?: string; /** For tests: a server that stands in for discord.com. */ baseUrl?: string }

export function discordIntegration(options: DiscordIntegrationOptions = {}): FormIntegration {
  return {
    type: 'discord',
    label: 'Discord',
    description: 'Post each answer in a Discord channel.',
    values: { webhookUrl: options.webhookUrl },
    options: MESSAGE_OPTIONS,
    setup: ['In Discord, open the settings of the channel, then Integrations, then Webhooks.', 'Click New Webhook, then Copy Webhook URL.', 'Paste the address below.'],
    credentials: [
      {
        name: 'webhookUrl',
        label: 'Discord webhook address',
        required: true,
        env: 'DISCORD_WEBHOOK_URL',
        placeholder: 'https://discord.com/api/webhooks/…',
        validate: (value) => (/^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\d+\/\S+$/.test(value) ? null : 'A Discord webhook address starts with https://discord.com/api/webhooks/.'),
      },
    ],
    async check({ credentials, fetch }) {
      const response = await fetch(at(credentials.webhookUrl!, options.baseUrl))
      if (!response.ok) throw await integrationError('Discord', response)
      return { detail: 'The Discord webhook works.' }
    },
    async send(args) {
      const url = new URL(at(args.credentials.webhookUrl!, options.baseUrl))
      // With `wait`, Discord answers only after the message is saved, with an error when it is not.
      url.searchParams.set('wait', 'true')
      const response = await args.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(discordMessage(args)) })
      if (response.status === 404) throw new FormIntegrationError('This Discord webhook was deleted. Make a new one and replace it in the form integrations settings.', { status: 404, retry: false })
      if (!response.ok) throw await integrationError('Discord', response)
      return { detail: 'Posted in Discord.' }
    },
  }
}
