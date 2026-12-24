// The delivery log on the submissions admin: the list in the detail view, and the "Sent to" column.
// Server components. Payload checked read access to the submission before it renders them.

import type { DefaultServerCellComponentProps, Payload, UIFieldServerProps } from 'payload'
import { cache } from 'react'

import { deliveriesOf, type DeliveryView } from '../../forms/integrations/deliveries'
import { DeliveryList } from './DeliveryList'
import './integrations.css'

export async function SubmissionDeliveries({ id, payload }: UIFieldServerProps) {
  if (id === undefined || id === null) return null
  const deliveries = await deliveriesOf(payload, [id]).catch(() => [])
  return deliveries.length > 0 ? <DeliveryList submission={String(id)} deliveries={deliveries} /> : null
}

/** Collects the ids of the rows that render together, so a list page is one query. */
const batch = cache((payload: Payload) => {
  let waiting: { ids: string[]; result: Promise<DeliveryView[]> } | null = null
  return async (id: string): Promise<DeliveryView[]> => {
    if (!waiting) {
      const next = { ids: [] as string[], result: Promise.resolve<DeliveryView[]>([]) }
      next.result = new Promise<void>((resolve) => void setTimeout(resolve, 0)).then(() => {
        waiting = null
        return deliveriesOf(payload, next.ids).catch(() => [])
      })
      waiting = next
    }
    waiting.ids.push(id)
    return (await waiting.result).filter((delivery) => delivery.submission === id)
  }
})

const WORDS: Partial<Record<DeliveryView['status'], string>> = { failed: 'failed', retrying: 'trying again', waiting: 'sending', sending: 'sending', skipped: 'not sent' }

export async function SubmissionDeliveriesCell({ payload, rowData }: DefaultServerCellComponentProps) {
  const id = (rowData as { id?: string | number } | undefined)?.id
  const deliveries = id === undefined ? [] : await batch(payload)(String(id))
  if (deliveries.length === 0) return <span className="form-deliveries__none">–</span>
  return (
    <span className="form-deliveries__cell">
      {deliveries.map((delivery) => (
        <span key={delivery.id} className={`form-delivery form-delivery--${delivery.status}`} title={delivery.error ?? delivery.detail ?? undefined}>
          {delivery.label}
          {WORDS[delivery.status] ? ` ${WORDS[delivery.status]}` : ''}
        </span>
      ))}
    </span>
  )
}
