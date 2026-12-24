'use client'

import { useId, useState, type ReactNode } from 'react'

import type { FormIntegrationInfo } from '../../forms/integrations/types'
import { Icon } from '../editor/icons'
import './integrations.css'

/** The service's first letter, as its mark in lists. */
export function ServiceMark({ label }: { label: string }) {
  return (
    <span className="form-service__mark" aria-hidden="true">
      {label.trim().charAt(0).toUpperCase()}
    </span>
  )
}

/** The "Add …" button and, once pressed, the services to choose from. */
export function ServiceChooser({ label, services, onChoose }: { label: string; services: readonly FormIntegrationInfo[]; onChoose: (service: FormIntegrationInfo) => void }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button type="button" className="form-service__add" onClick={() => setOpen(true)}>
        <Icon name="plus" size={14} />
        {label}
      </button>
    )
  }
  return (
    <div className="form-service__chooser">
      <div className="form-service__chooser-head">
        <span>Choose a service</span>
        <button type="button" className="form-service__icon-button" aria-label="Cancel" onClick={() => setOpen(false)}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <ul>
        {services.map((service) => (
          <li key={service.type}>
            <button
              type="button"
              className="form-service__choice"
              onClick={() => {
                setOpen(false)
                onChoose(service)
              }}
            >
              <ServiceMark label={service.label} />
              <span>
                <span className="form-service__name">{service.label}</span>
                <span className="form-service__sub">{service.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export type RowTone = 'ok' | 'warning' | 'off'

/** One service of a list: its mark, name and state, and its settings when open. */
export function ServiceRow({ label, name, state, tone, open, onToggle, children }: { label: string; name: string; state: string; tone: RowTone; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className="form-service" data-open={open || undefined}>
      <button type="button" className="form-service__head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <ServiceMark label={label} />
        <span className="form-service__title">
          <span className="form-service__name">{name}</span>
          <span className={`form-service__state form-service__state--${tone}`}>{state}</span>
        </span>
        <Icon name="chevronDown" size={14} className="form-service__chevron" />
      </button>
      {open && (
        <div id={id} className="form-service__body">
          {children}
        </div>
      )}
    </div>
  )
}

/** The result of a test or a check, in the service's own words. */
export function Result({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={`form-service__result form-service__result--${ok ? 'ok' : 'bad'}`} role={ok ? 'status' : 'alert'}>
      <Icon name={ok ? 'check' : 'warning'} size={14} />
      <span>{children}</span>
    </p>
  )
}
