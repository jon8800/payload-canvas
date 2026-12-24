// The endpoints of the form integrations. Every one checks the user first: setting up needs an
// admin user who may change forms, the delivery log needs read access to the submission. No answer
// holds a key.

import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'

import { isAdminUser } from '../../plugin/access'
import { normalizeIntegrations } from './config'
import { integrationFields, sampleRows, submissionContent } from './content'
import { deliveriesOf, sendAgain, type DeliveryView } from './deliveries'
import { askService, canEditForms, canOpenSettings, connectionInfos, formIntegrationsOf, sendSubmission, settingsUrlFor, siteUrlOf, type FormIntegrationsRuntime } from './runtime'
import { FORM_INTEGRATIONS_PATH, type AskAnswer, type FormIntegrationsAnswer, type SendAgainAnswer, type TestAnswer } from './shared'
import { FormIntegrationError } from './types'

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const refuse = (status: number, error: string) => json({ ok: false, error }, status)

type Handler = (req: PayloadRequest, runtime: FormIntegrationsRuntime, body: Record<string, unknown>) => Promise<Response>

function endpoint(method: 'get' | 'post', path: string, needs: 'forms' | 'admin', handler: Handler): Endpoint {
  return {
    method,
    path: `${FORM_INTEGRATIONS_PATH}${path}`,
    handler: async (req) => {
      const runtime = formIntegrationsOf(req.payload)
      if (!runtime) return refuse(404, 'Form integrations are off.')
      if (!isAdminUser({ req })) return refuse(401, 'Sign in to the admin first.')
      if (needs === 'forms' && !(await canEditForms(req, runtime))) return refuse(403, 'You are not allowed to change forms.')
      if (method === 'post') await addDataAndFileToRequest(req).catch(() => undefined)
      const body = req.data && typeof req.data === 'object' ? (req.data as Record<string, unknown>) : {}
      try {
        return await handler(req, runtime, body)
      } catch (error) {
        if (error instanceof FormIntegrationError) return refuse(503, error.message)
        throw error
      }
    },
  }
}

const str = (value: unknown) => (typeof value === 'string' ? value : '')
const objectOf = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

/** The submissions of `ids` the user may read. */
async function readable(req: PayloadRequest, runtime: FormIntegrationsRuntime, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const { docs } = await req.payload.find({ collection: runtime.slugs.submissions as never, where: { id: { in: [...ids] } }, depth: 0, limit: ids.length, pagination: false, overrideAccess: false, user: req.user, req })
  return (docs as Array<{ id: string | number }>).map((doc) => String(doc.id))
}

export function formIntegrationEndpoints(): Endpoint[] {
  return [
    // The services, the connections (names only) and the settings page, for the form's settings.
    endpoint('get', '', 'forms', async (req, runtime) =>
      json({
        ok: true,
        integrations: runtime.infos,
        connections: await connectionInfos(req.payload, runtime),
        settingsUrl: await settingsUrlFor(req, runtime),
        userEmail: str((req.user as { email?: unknown } | null)?.email) || null,
      } satisfies FormIntegrationsAnswer),
    ),

    // The choices of an option, the fields of a service, or a check of a connection.
    endpoint('post', '/ask', 'admin', async (req, runtime, body) => {
      const want = body.want === 'targets' || body.want === 'check' ? body.want : { option: str(body.option) }
      // "Check connection" is a button of the settings with the keys, which have a rule of their own.
      const allowed = (await canEditForms(req, runtime)) || (want === 'check' && (await canOpenSettings(req, runtime)))
      if (!allowed) return refuse(403, 'You are not allowed to change forms.')
      try {
        const answer = await askService(req.payload, runtime, { type: str(body.type), connection: str(body.connection) || undefined, options: objectOf(body.options), want })
        return json({ ok: true, ...answer } satisfies AskAnswer)
      } catch (error) {
        if (!(error instanceof FormIntegrationError)) throw error
        return json({ ok: false, error: error.message } satisfies AskAnswer)
      }
    }),

    // "Send a test": made-up answers, sent now with the settings on the screen (saved or not).
    endpoint('post', '/test', 'forms', async (req, runtime, body) => {
      const parsed = normalizeIntegrations([body.integration], runtime.infos)
      if (!parsed.ok || !parsed.list[0]) return refuse(400, parsed.ok ? 'Send an integration.' : parsed.error)
      const rows = (Array.isArray(body.fields) ? body.fields : []).slice(0, 200).map(objectOf) as Array<{ blockType?: string; name?: string; label?: string }>
      const fields = rows.map((row) => ({ ...row, name: str(row.name), label: str(row.label), blockType: str(row.blockType) || 'text' }))
      const site = siteUrlOf(req.payload, runtime)
      const outcome = await sendSubmission(req.payload, runtime, {
        config: parsed.list[0],
        fields: integrationFields(fields),
        idempotencyKey: `test_${crypto.randomUUID()}`,
        submission: {
          id: 'test',
          createdAt: new Date().toISOString(),
          form: { id: str(body.form) || 'test', title: str(body.title) || 'Form' },
          ...submissionContent(fields, sampleRows(fields, str(body.email) || null), site),
          pageUrl: null,
          adminUrl: null,
          test: true,
        },
      })
      if (outcome.status === 'failed') return json({ ok: false, error: outcome.error } satisfies TestAnswer)
      return json({ ok: outcome.status === 'sent', ...(outcome.status === 'sent' ? { detail: outcome.detail ?? 'Sent.' } : { error: outcome.detail }) } as TestAnswer)
    }),

    // The delivery log of one submission.
    endpoint('get', '/deliveries/:submission', 'admin', async (req, runtime) => {
      const ids = await readable(req, runtime, [String(req.routeParams?.submission ?? '')])
      if (ids.length === 0) return refuse(404, 'This submission does not exist, or you may not read it.')
      return json({ ok: true, deliveries: await deliveriesOf(req.payload, ids) } satisfies { ok: true; deliveries: DeliveryView[] })
    }),

    endpoint('post', '/deliveries/:submission/send-again', 'admin', async (req, runtime, body) => {
      const ids = await readable(req, runtime, [String(req.routeParams?.submission ?? '')])
      const delivery = (await deliveriesOf(req.payload, ids)).find((item) => String(item.id) === String(body.delivery))
      if (!delivery) return refuse(404, 'This delivery does not exist, or you may not read its submission.')
      const result = await sendAgain(req.payload, delivery.id, typeof body.attempts === 'number' ? body.attempts : -1)
      return json(result satisfies SendAgainAnswer, result.ok ? 200 : 409)
    }),
  ]
}
