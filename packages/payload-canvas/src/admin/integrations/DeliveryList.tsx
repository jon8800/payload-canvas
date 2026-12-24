'use client'

// Where a submission was sent, with the service's real answer and "Send again".

import { Button, useTranslation } from '@payloadcms/ui'
import { useEffect, useState } from 'react'

import type { DeliveryStatus, DeliveryView, SendAgainAnswer } from '../../forms/integrations/shared'
import { useIntegrationsCall } from './api'
import { Result, ServiceMark } from './parts'
import './integrations.css'

const STATUS: Record<DeliveryStatus, string> = { waiting: 'Sending', sending: 'Sending', retrying: 'Trying again', sent: 'Sent', failed: 'Failed', skipped: 'Not sent' }
const running = (delivery: DeliveryView) => delivery.status === 'waiting' || delivery.status === 'sending'

/** How often, and how many times, the list looks for the result of a running delivery. */
const POLL_MS = 1500
const MAX_POLLS = 40

export function DeliveryList({ submission, deliveries: initial }: { submission: string; deliveries: DeliveryView[] }) {
  const call = useIntegrationsCall()
  const { i18n } = useTranslation()
  const [deliveries, setDeliveries] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [polls, setPolls] = useState(0)
  const waiting = deliveries.some(running) && polls < MAX_POLLS
  const base = `/deliveries/${encodeURIComponent(submission)}`

  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(async () => {
      const answer = await call<{ ok: true; deliveries: DeliveryView[] }>(base)
      if (answer.ok) setDeliveries(answer.deliveries)
      setPolls((count) => count + 1)
    }, POLL_MS)
    return () => clearTimeout(timer)
  }, [waiting, polls, base, call])

  const again = async (delivery: DeliveryView) => {
    setBusy(String(delivery.id))
    setProblem(null)
    const answer = await call<SendAgainAnswer>(`${base}/send-again`, { delivery: delivery.id, attempts: delivery.attempts })
    if (answer.ok) setDeliveries((list) => list.map((item) => (item.id === answer.delivery.id ? answer.delivery : item)))
    else setProblem(answer.error)
    setPolls(0)
    setBusy(null)
  }
  const time = (value: string) => new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

  return (
    <section className="form-deliveries">
      <h3 className="form-submission__subtitle">Sent to</h3>
      <ul>
        {deliveries.map((delivery) => {
          const sending = busy === String(delivery.id) || running(delivery)
          return (
            <li key={delivery.id} className="form-deliveries__row">
              <ServiceMark label={delivery.label} />
              <div className="form-deliveries__text">
                <p className="form-deliveries__line">
                  <span className="form-service__name">{delivery.label}</span>
                  <span className={`form-delivery form-delivery--${sending ? 'waiting' : delivery.status}`}>{sending ? STATUS.sending : STATUS[delivery.status]}</span>
                </p>
                {!sending && (delivery.error || delivery.detail) ? <p className={delivery.error ? 'form-deliveries__error' : 'form-deliveries__detail'}>{delivery.error ?? delivery.detail}</p> : null}
                {!sending && (
                  // The server and the browser may have other time zones.
                  <p className="form-deliveries__detail" suppressHydrationWarning>
                    {delivery.nextAt ? `Next try: ${time(delivery.nextAt)}` : time(delivery.at)}
                    {delivery.attempts > 1 ? ` · ${delivery.attempts} tries` : ''}
                  </p>
                )}
              </div>
              {delivery.status !== 'skipped' && (
                <Button buttonStyle="secondary" size="small" margin={false} disabled={sending} onClick={() => void again(delivery)}>
                  {delivery.status === 'retrying' ? 'Send now' : 'Send again'}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {problem && <Result ok={false}>{problem}</Result>}
    </section>
  )
}
