// Delivering submissions: the queue, the tries and the log. Server only.
//
// - A submission's save writes one `delivery` per integration of its form in the same transaction,
//   so both exist or neither does. Nothing is sent there. The visitor never waits.
// - After the response (Next's `after`, else a timer) the server reads the delivery without that
//   transaction: it shows only once the save is committed. A timer in every server also picks up
//   what is due: tries that wait, and deliveries a stopped server left.
// - A try is claimed by creating its `attempt` row, whose key ("<delivery>:<number>") is unique in the
//   database. Two servers that see the same delivery both try to create the row; one gets it.
//   This works on every database adapter, unlike an update with a condition.
// - A server that stops during a request leaves an attempt without an outcome. After its time is
//   over, the delivery is tried again with the same idempotency key.

import { createHash } from 'node:crypto'
import { after } from 'next/server'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, CollectionConfig, Payload, PayloadRequest } from 'payload'

import { TICK_FIELD_TYPES } from '../answers'
import { SUBMISSION_PAGE_FIELD } from '../submissionsAdmin'
import { safePageUrl } from '../summary'
import { normalizeIntegrations } from './config'
import { absoluteUrl, integrationFields, submissionContent } from './content'
import { deadlineMs, formIntegrationsOf, sendSubmission, siteUrlOf, type FormIntegrationsRuntime, type SendOutcome } from './runtime'
import { FORM_INTEGRATIONS_FIELD, type FormIntegrationConfig } from './types'

export const DEFAULT_DELIVERIES_SLUG = 'builder-form-deliveries'
export const DEFAULT_ATTEMPTS_SLUG = 'builder-form-delivery-attempts'

/**
 * `context` flag of a submission that is not sent anywhere (an import, a seed):
 * `payload.create({ collection: 'form-submissions', data, context: { [SKIP_FORM_INTEGRATIONS_CONTEXT]: true } })`.
 */
export const SKIP_FORM_INTEGRATIONS_CONTEXT = 'builderSkipFormIntegrations'

/** `waiting`: not tried yet. `retrying`: a try failed and the next one is planned. */
export type DeliveryStatus = 'waiting' | 'sending' | 'retrying' | 'sent' | 'failed' | 'skipped'

export type Delivery = {
  id: string | number
  submission: string
  form: string
  integration: string
  type: string
  label: string
  status: DeliveryStatus
  /** How many tries there were, over all rounds. The number of the last attempt row. */
  attempts: number
  /** Tries since the submission or the last "Send again". */
  tries: number
  /** Goes up with "Send again", so the receiver does not drop it as a repeat. */
  round: number
  nextAt: string | null
  detail: string | null
  error: string | null
  httpStatus: number | null
  finishedAt: string | null
  createdAt: string
  updatedAt: string
}

type Attempt = { id: string | number; key: string; delivery: string; startedAt: string; finishedAt: string | null; outcome: string | null; detail: string | null; httpStatus: number | null; nextAt: string | null }

const nobody = () => false

/** The two collections of the log. Only the plugin reads and writes them. */
export function deliveryCollections(slugs: { deliveries: string; attempts: string }): CollectionConfig[] {
  const shared = {
    access: { read: nobody, create: nobody, update: nobody, delete: nobody },
    admin: { hidden: true },
    graphQL: false as const,
    lockDocuments: false as const,
    disableDuplicate: true,
  }
  return [
    {
      ...shared,
      slug: slugs.deliveries,
      labels: { singular: 'Form delivery', plural: 'Form deliveries' },
      fields: [
        // One delivery per submission and integration.
        { name: 'key', type: 'text', required: true, unique: true, index: true },
        { name: 'submission', type: 'text', required: true, index: true },
        { name: 'form', type: 'text', index: true },
        { name: 'integration', type: 'text', required: true },
        { name: 'type', type: 'text', required: true },
        { name: 'label', type: 'text' },
        { name: 'status', type: 'text', required: true, index: true },
        { name: 'attempts', type: 'number', required: true, defaultValue: 0 },
        { name: 'tries', type: 'number', required: true, defaultValue: 0 },
        { name: 'round', type: 'number', required: true, defaultValue: 0 },
        { name: 'nextAt', type: 'date', index: true },
        { name: 'detail', type: 'textarea' },
        { name: 'error', type: 'textarea' },
        { name: 'httpStatus', type: 'number' },
        { name: 'finishedAt', type: 'date' },
      ],
    },
    {
      ...shared,
      slug: slugs.attempts,
      labels: { singular: 'Form delivery attempt', plural: 'Form delivery attempts' },
      fields: [
        // Unique in the database: creating the row is the claim.
        { name: 'key', type: 'text', required: true, unique: true, index: true },
        { name: 'delivery', type: 'text', required: true, index: true },
        { name: 'startedAt', type: 'date', required: true },
        { name: 'finishedAt', type: 'date' },
        { name: 'outcome', type: 'text' },
        { name: 'detail', type: 'textarea' },
        { name: 'httpStatus', type: 'number' },
        { name: 'nextAt', type: 'date' },
      ],
    },
  ]
}

type Api = {
  find(args: Record<string, unknown>): Promise<{ docs: Record<string, unknown>[] }>
  findByID(args: Record<string, unknown>): Promise<Record<string, unknown> | null>
  create(args: Record<string, unknown>): Promise<Record<string, unknown>>
  update(args: Record<string, unknown>): Promise<Record<string, unknown>>
  delete(args: Record<string, unknown>): Promise<unknown>
}
const api = (payload: Payload) => payload as unknown as Api
const system = { depth: 0, overrideAccess: true } as const

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'string' || typeof value === 'number') return value
  return value && typeof value === 'object' && 'id' in value ? idOf((value as { id: unknown }).id) : null
}

// ---------------------------------------------------------------------------
// The submissions hooks
// ---------------------------------------------------------------------------

/** A stored submission a site marked as spam itself. (The plugin's own spam checks refuse it before it is stored.) */
const isSpam = (doc: Record<string, unknown>) => doc.spam === true || doc.isSpam === true || doc.status === 'spam'

const ticked = (rows: unknown, name: string): boolean => {
  const row = (Array.isArray(rows) ? rows : []).find((item: { field?: unknown }) => item?.field === name) as { value?: unknown } | undefined
  return ['true', 'on', '1', 'yes'].includes(String(row?.value ?? '').trim().toLowerCase())
}

/** The submissions `afterChange` hook: writes the deliveries of a new submission. Never fails the submission by itself. */
export function queueDeliveries(): CollectionAfterChangeHook {
  return async ({ context, doc, operation, req }) => {
    if (operation !== 'create' || context?.[SKIP_FORM_INTEGRATIONS_CONTEXT] === true) return doc
    const runtime = formIntegrationsOf(req.payload)
    const formId = idOf(doc?.form)
    if (!runtime || formId === null) return doc
    try {
      const form = await api(req.payload).findByID({ ...system, collection: runtime.slugs.forms, id: formId, req, disableErrors: true })
      const parsed = normalizeIntegrations(form?.[FORM_INTEGRATIONS_FIELD], runtime.infos)
      if (!form || !parsed.ok) return doc
      const active = parsed.list.filter((config) => config.enabled !== false)
      if (active.length === 0 || isSpam(doc)) return doc
      if (runtime.shouldSend && !(await runtime.shouldSend({ submission: doc, form, req }))) return doc
      const now = new Date().toISOString()
      const fields = integrationFields(form.fields as never)
      const ids: Array<string | number> = []
      for (const config of active) {
        const label = runtime.infos.find((info) => info.type === config.type)?.label ?? config.type
        const box = config.onlyIf ? fields.find((field) => field.name === config.onlyIf) : undefined
        const skip = Boolean(box && TICK_FIELD_TYPES.has(box.blockType) && !ticked(doc.submissionData, box.name))
        const delivery = await api(req.payload).create({
          ...system,
          collection: runtime.slugs.deliveries,
          req,
          data: {
            key: `${String(doc.id)}:${config.id}`,
            submission: String(doc.id),
            form: String(formId),
            integration: config.id,
            type: config.type,
            label,
            status: skip ? 'skipped' : 'waiting',
            attempts: 0,
            tries: 0,
            round: 0,
            nextAt: skip ? null : now,
            detail: skip ? `"${box!.label}" was not ticked.` : null,
            finishedAt: skip ? now : null,
          },
        })
        if (!skip) ids.push(delivery.id as string | number)
      }
      if (ids.length > 0) deliverAfterResponse(req, ids)
    } catch (error) {
      req.payload.logger.error({ err: error, msg: `website builder: could not queue the integrations of form submission ${String(doc?.id)}` })
    }
    return doc
  }
}

/** The submissions `afterDelete` hook: the log goes with the submission. */
export function deleteDeliveries(): CollectionAfterDeleteHook {
  return async ({ doc, id, req }) => {
    const runtime = formIntegrationsOf(req.payload)
    if (!runtime) return doc
    const { docs } = await api(req.payload).find({ ...system, collection: runtime.slugs.deliveries, where: { submission: { equals: String(id) } }, pagination: false, req })
    if (docs.length === 0) return doc
    await api(req.payload).delete({ ...system, collection: runtime.slugs.attempts, where: { delivery: { in: docs.map((item) => String(item.id)) } }, req })
    await api(req.payload).delete({ ...system, collection: runtime.slugs.deliveries, where: { id: { in: docs.map((item) => item.id) } }, req })
    return doc
  }
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/** How often each server looks for deliveries that are due. */
const SWEEP_MS = 30_000
/** Waits for the save to commit: the delivery shows only then. */
const COMMIT_WAITS_MS = [0, 100, 300, 1000, 3000, 10_000]
const PARALLEL = 4
const BATCH = 20
/** The wait before each next try: 30 seconds, 2 minutes, 10 minutes, 1 hour, 6 hours, then 6 hours. */
const BACKOFF_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000]
const DAY_MS = 86_400_000

/** The wait after try number `tries`, a little different each time so servers do not all call at once. */
export function backoffMs(tries: number, retryAfter: number | null = null, random = Math.random): number {
  const base = BACKOFF_MS[Math.min(Math.max(tries, 1), BACKOFF_MS.length) - 1]!
  return Math.min(DAY_MS, Math.max(Math.round(base * (0.9 + random() * 0.2)), retryAfter ?? 0))
}

const pause = (ms: number) => new Promise<void>((resolve) => void setTimeout(resolve, ms))

/** One set of running deliveries and one timer per Payload in this process (a hot reload keeps the Payload). */
type Worker = { running: Set<string>; timer: ReturnType<typeof setInterval> | null }
const workers: WeakMap<object, Worker> = ((globalThis as { __payloadCanvasFormDeliveries?: WeakMap<object, Worker> }).__payloadCanvasFormDeliveries ??= new WeakMap())
const workerOf = (payload: Payload): Worker => {
  const known = workers.get(payload)
  if (known) return known
  const worker: Worker = { running: new Set(), timer: null }
  workers.set(payload, worker)
  return worker
}

/** Sends the deliveries once the response is out and the save is committed. Never throws and never waits. */
function deliverAfterResponse(req: PayloadRequest, ids: Array<string | number>): void {
  const { payload } = req
  const run = () =>
    Promise.all(ids.map((id) => deliverWhenStored(payload, id))).catch((error: unknown) => {
      payload.logger.error({ err: error, msg: 'website builder: form integrations failed' })
    })
  startDeliveryWorker(payload)
  // The Local API may run in a job, in the context of an old request, where Next drops the call.
  if (req.payloadAPI !== 'local') {
    try {
      after(async () => void (await run()))
      return
    } catch {
      // Not inside a Next request.
    }
  }
  setTimeout(() => void run(), 0)
}

async function deliverWhenStored(payload: Payload, id: string | number): Promise<void> {
  for (const wait of COMMIT_WAITS_MS) {
    if (wait > 0) await pause(wait)
    const runtime = formIntegrationsOf(payload)
    if (!runtime) return
    if (await loadDelivery(payload, runtime, id)) return deliver(payload, id)
  }
  // Rolled back, or a very long transaction: then the timer finds it.
}

const loadDelivery = async (payload: Payload, runtime: FormIntegrationsRuntime, id: string | number) =>
  (await api(payload).findByID({ ...system, collection: runtime.slugs.deliveries, id, disableErrors: true })) as Delivery | null

const loadAttempt = async (payload: Payload, runtime: FormIntegrationsRuntime, key: string) =>
  ((await api(payload).find({ ...system, collection: runtime.slugs.attempts, where: { key: { equals: key } }, limit: 1, pagination: false })).docs[0] as Attempt | undefined) ?? null

const updateDelivery = async (payload: Payload, runtime: FormIntegrationsRuntime, id: string | number, data: Partial<Delivery>) =>
  (await api(payload).update({ ...system, collection: runtime.slugs.deliveries, id, data })) as unknown as Delivery

/** How long a try belongs to the server that claimed it. */
const leaseMs = (runtime: FormIntegrationsRuntime) => deadlineMs(runtime) + 60_000

/** Tries one delivery when it is due. Safe to call from any number of servers at once. */
export async function deliver(payload: Payload, id: string | number): Promise<void> {
  const { running } = workerOf(payload)
  const key = String(id)
  if (running.has(key)) return
  running.add(key)
  try {
    await deliverOnce(payload, id)
  } catch (error) {
    payload.logger.error({ err: error, msg: `website builder: form delivery ${key} failed` })
  } finally {
    running.delete(key)
  }
}

async function deliverOnce(payload: Payload, id: string | number): Promise<void> {
  const runtime = formIntegrationsOf(payload)
  const delivery = runtime ? await loadDelivery(payload, runtime, id) : null
  if (!runtime || !delivery || !['waiting', 'retrying', 'sending'].includes(delivery.status)) return
  if (delivery.nextAt && Date.parse(delivery.nextAt) > Date.now()) return
  // Its server stopped in the middle, or could not write the result.
  if (delivery.status === 'sending') return settle(payload, runtime, delivery, delivery.attempts)

  const number = delivery.attempts + 1
  const attemptKey = `${String(delivery.id)}:${number}`
  const startedAt = new Date()
  let attempt: Attempt
  try {
    attempt = (await api(payload).create({
      ...system,
      collection: runtime.slugs.attempts,
      data: { key: attemptKey, delivery: String(delivery.id), startedAt: startedAt.toISOString() },
    })) as unknown as Attempt
  } catch (error) {
    // Another server has this try. It writes the result, unless it stopped right after the claim.
    if (await loadAttempt(payload, runtime, attemptKey)) return settle(payload, runtime, delivery, number)
    throw error
  }
  await updateDelivery(payload, runtime, delivery.id, {
    status: 'sending',
    attempts: number,
    // Until then the try is this server's.
    nextAt: new Date(startedAt.getTime() + leaseMs(runtime)).toISOString(),
  })
  const outcome = await sendStored(payload, runtime, delivery)
  const tries = delivery.tries + 1
  const again = outcome.status === 'failed' && outcome.retry && tries < runtime.maxAttempts
  const wait = outcome.status === 'failed' && again ? backoffMs(tries, outcome.retryAfterMs) : 0
  const finishedAt = new Date().toISOString()
  // The attempt first: it is the record another server goes by.
  await api(payload).update({
    ...system,
    collection: runtime.slugs.attempts,
    id: attempt.id,
    data: {
      finishedAt,
      outcome: again ? 'retrying' : outcome.status,
      detail: outcome.status === 'failed' ? outcome.error : outcome.detail,
      httpStatus: outcome.status === 'failed' ? outcome.httpStatus : null,
      nextAt: again ? new Date(Date.now() + wait).toISOString() : null,
    },
  })
  await settle(payload, runtime, delivery, number)
  // A short wait is timed here; a longer one is found by the timer of any server.
  if (again && wait <= 10 * 60_000) setTimeout(() => void deliver(payload, delivery.id), wait + 50).unref()
}

/**
 * Writes the result of try `number` on the delivery, from its attempt row. A try without a result
 * is still running, or its server stopped: after its time the delivery is due again.
 */
async function settle(payload: Payload, runtime: FormIntegrationsRuntime, before: Delivery, number: number): Promise<void> {
  const attempt = await loadAttempt(payload, runtime, `${String(before.id)}:${number}`)
  const delivery = await loadDelivery(payload, runtime, before.id)
  // Someone else settled it, or it went on (another try, "Send again").
  if (!attempt || !delivery || delivery.attempts > number || (delivery.attempts === number && delivery.status !== 'sending')) return
  const tries = before.attempts === number ? delivery.tries : before.tries
  if (attempt.outcome) {
    const status = attempt.outcome as DeliveryStatus
    const bad = status === 'failed' || status === 'retrying'
    await updateDelivery(payload, runtime, delivery.id, {
      status,
      attempts: number,
      tries: tries + 1,
      nextAt: attempt.nextAt,
      detail: bad ? null : attempt.detail,
      error: bad ? attempt.detail : null,
      httpStatus: attempt.httpStatus,
      finishedAt: status === 'retrying' ? null : attempt.finishedAt,
    })
    return
  }
  const free = Date.parse(attempt.startedAt) + leaseMs(runtime)
  if (free > Date.now()) return
  const last = tries + 1 >= runtime.maxAttempts
  const error = 'The server stopped before the service answered.'
  const now = new Date().toISOString()
  await api(payload).update({ ...system, collection: runtime.slugs.attempts, id: attempt.id, data: { finishedAt: now, outcome: last ? 'failed' : 'retrying', detail: error, nextAt: last ? null : now } })
  await updateDelivery(payload, runtime, delivery.id, { status: last ? 'failed' : 'retrying', attempts: number, tries: tries + 1, nextAt: last ? null : now, error, detail: null, finishedAt: last ? now : null })
}

/** The key that stays the same for every try of one round. */
export const idempotencyKeyOf = (delivery: Pick<Delivery, 'submission' | 'integration' | 'round'>) =>
  `msg_${createHash('sha256').update(`${delivery.submission}:${delivery.integration}:${delivery.round}`).digest('hex').slice(0, 32)}`

const gone = (error: string): SendOutcome => ({ status: 'failed', error, httpStatus: null, retry: false, retryAfterMs: null })

/** Sends the stored submission with the form's settings of now, so a repaired form works with "Send again". */
async function sendStored(payload: Payload, runtime: FormIntegrationsRuntime, delivery: Delivery): Promise<SendOutcome> {
  try {
    const submission = await api(payload).findByID({ ...system, collection: runtime.slugs.submissions, id: storedId(payload, delivery.submission), disableErrors: true })
    if (!submission) return gone('The submission was deleted.')
    const formId = idOf(submission.form)
    const form = formId === null ? null : await api(payload).findByID({ ...system, collection: runtime.slugs.forms, id: formId, disableErrors: true })
    if (!form) return gone('The form was deleted.')
    const parsed = normalizeIntegrations(form[FORM_INTEGRATIONS_FIELD], runtime.infos)
    const config: FormIntegrationConfig | undefined = parsed.ok ? parsed.list.find((item) => item.id === delivery.integration) : undefined
    if (!config) return gone('This integration was removed from the form.')
    const site = siteUrlOf(payload, runtime)
    const content = submissionContent(form.fields as never, submission.submissionData as never, site)
    const page = safePageUrl(submission[SUBMISSION_PAGE_FIELD])
    const admin = payload.config.routes?.admin ?? '/admin'
    return await sendSubmission(payload, runtime, {
      config,
      fields: integrationFields(form.fields as never),
      idempotencyKey: idempotencyKeyOf(delivery),
      submission: {
        id: String(submission.id),
        createdAt: String(submission.createdAt ?? delivery.createdAt),
        form: { id: String(formId), title: typeof form.title === 'string' && form.title ? form.title : 'Form' },
        ...content,
        pageUrl: page ? absoluteUrl(page, site) : null,
        adminUrl: site ? absoluteUrl(`${admin === '/' ? '' : admin}/collections/${runtime.slugs.submissions}/${String(submission.id)}`, site) : null,
        test: false,
      },
    })
  } catch (error) {
    // The database, not the service: worth another try. The text stays in the server log.
    payload.logger.error({ err: error, msg: `website builder: could not prepare form delivery ${String(delivery.id)}` })
    return { status: 'failed', error: 'The submission could not be read.', httpStatus: null, retry: true, retryAfterMs: null }
  }
}

/** The log keeps ids as text. Number ids go back to numbers. */
const storedId = (payload: Payload, id: string): string | number => ((payload.db as { defaultIDType?: string }).defaultIDType === 'number' && /^\d+$/.test(id) ? Number(id) : id)

/**
 * Sends everything that is due. Each server calls it on a timer. Where no server keeps running
 * (serverless), call it from a cron job. Returns how many deliveries it looked at.
 */
export async function processFormDeliveries(payload: Payload): Promise<number> {
  const runtime = formIntegrationsOf(payload)
  if (!runtime) return 0
  const seen = new Set<string>()
  for (;;) {
    const { docs } = await api(payload).find({
      ...system,
      collection: runtime.slugs.deliveries,
      where: { and: [{ status: { in: ['waiting', 'retrying', 'sending'] } }, { nextAt: { less_than_equal: new Date().toISOString() } }] },
      sort: 'nextAt',
      limit: BATCH,
      pagination: false,
    })
    const due = (docs as unknown as Delivery[]).filter((delivery) => !seen.has(String(delivery.id)))
    if (due.length === 0) return seen.size
    for (const delivery of due) seen.add(String(delivery.id))
    const queue = [...due]
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await deliver(payload, next.id)
      }),
    )
  }
}

/** Starts this server's timer, once. It never keeps the process alive. */
export function startDeliveryWorker(payload: Payload): void {
  const worker = workerOf(payload)
  if (worker.timer) return
  let busy = false
  const sweep = async () => {
    if (busy) return
    busy = true
    try {
      await processFormDeliveries(payload)
    } catch (error) {
      payload.logger.warn({ err: error, msg: 'website builder: could not look for form deliveries' })
    } finally {
      busy = false
    }
  }
  worker.timer = setInterval(() => void sweep(), SWEEP_MS)
  worker.timer.unref()
  // What a stopped server left. A moment later, so the start of the server is not slower.
  setTimeout(() => void sweep(), 2000).unref()
}

/** True in a running Next server: not in a build, a script or a migration. */
export const isRunningServer = (env: Record<string, string | undefined> = process.env) => Boolean(env.NEXT_RUNTIME) && env.NEXT_PHASE !== 'phase-production-build'

// ---------------------------------------------------------------------------
// The log and "Send again"
// ---------------------------------------------------------------------------

/** A delivery for the admin. */
export type DeliveryView = Pick<Delivery, 'id' | 'type' | 'label' | 'status' | 'attempts' | 'nextAt' | 'detail' | 'error'> & { submission: string; at: string }

export const deliveryView = (delivery: Delivery): DeliveryView => ({
  id: delivery.id,
  submission: delivery.submission,
  type: delivery.type,
  label: delivery.label,
  status: delivery.status,
  attempts: delivery.attempts,
  nextAt: delivery.status === 'retrying' ? delivery.nextAt : null,
  detail: delivery.detail ?? null,
  error: delivery.error ?? null,
  at: delivery.finishedAt ?? delivery.updatedAt,
})

/** The deliveries of some submissions, oldest first. The caller checks that the user may read the submissions. */
export async function deliveriesOf(payload: Payload, submissions: ReadonlyArray<string | number>): Promise<DeliveryView[]> {
  const runtime = formIntegrationsOf(payload)
  if (!runtime || submissions.length === 0) return []
  const { docs } = await api(payload).find({ ...system, collection: runtime.slugs.deliveries, where: { submission: { in: submissions.map(String) } }, sort: 'id', pagination: false })
  return (docs as unknown as Delivery[]).map(deliveryView)
}

/**
 * "Send again": the delivery is due now, with a new count of tries. `attempts`: the number the
 * person saw, so a second click on an old page sends nothing.
 */
export async function sendAgain(payload: Payload, id: string | number, attempts: number): Promise<{ ok: true; delivery: DeliveryView } | { ok: false; error: string }> {
  const runtime = formIntegrationsOf(payload)
  const delivery = runtime ? await loadDelivery(payload, runtime, id) : null
  if (!runtime || !delivery) return { ok: false, error: 'This delivery no longer exists.' }
  if (delivery.status === 'sending' || delivery.status === 'waiting') return { ok: false, error: 'It is being sent right now.' }
  // A tick box that was not ticked, or no email address: sending it anyway is never right.
  if (delivery.status === 'skipped') return { ok: false, error: 'This answer is not meant for this service.' }
  if (delivery.attempts !== attempts) return { ok: false, error: 'It was sent again already.' }
  const next = await updateDelivery(payload, runtime, delivery.id, {
    status: 'waiting',
    // Written back: when another server started a try since, the claim of this number fails.
    attempts: delivery.attempts,
    tries: 0,
    // A failed one keeps its key: the service may have got it after all.
    round: delivery.status === 'sent' ? delivery.round + 1 : delivery.round,
    nextAt: new Date().toISOString(),
    error: null,
    detail: null,
    httpStatus: null,
    finishedAt: null,
  })
  startDeliveryWorker(payload)
  await deliver(payload, delivery.id)
  return { ok: true, delivery: deliveryView((await loadDelivery(payload, runtime, delivery.id)) ?? next) }
}
