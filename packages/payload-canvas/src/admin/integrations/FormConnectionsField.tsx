'use client'

// The connections in the "Form integrations" global: one entry per account or channel, with its
// keys. A saved key never reaches the browser: the field shows only "Saved, ends in …4f2a". The
// value it sends holds new keys (text), `null` to clear one, or nothing to keep it.

import { Button, TextareaInput, TextInput, useDocumentInfo, useField, useFormInitializing, useFormModified } from '@payloadcms/ui'
import type { JSONFieldClientComponent } from 'payload'
import { useEffect, useState, type ChangeEvent } from 'react'

import type { AiKeyStatus } from '../../ai/settings/shared'
import { createId } from '../../core/ids'
import type { AskAnswer, FormConnectionsCustom, FormConnectionView } from '../../forms/integrations/shared'
import type { FormIntegrationInfo } from '../../forms/integrations/types'
import { useIntegrationsCall } from './api'
import { Result, ServiceChooser, ServiceMark, ServiceRow } from './parts'
import './integrations.css'

type Row = { id: string; type: string; name: string; values?: Record<string, string | null>; status?: Record<string, AiKeyStatus> }

const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])

/** A random signing secret in the Standard Webhooks form. */
function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return `whsec_${btoa(String.fromCharCode(...bytes))}`
}

export const FormConnectionsField: JSONFieldClientComponent = function FormConnectionsField({ path, field, readOnly }) {
  const { value, setValue, disabled, errorMessage, showError } = useField<Row[] | null>({ path })
  const saved = rowsOf((useDocumentInfo().data as Record<string, unknown> | undefined)?.[path]) as unknown as FormConnectionView[]
  const modified = useFormModified()
  const custom = (field.admin?.custom as { formConnections?: FormConnectionsCustom } | undefined)?.formConnections
  const services = custom?.integrations ?? []
  const rows = rowsOf(value)
  const locked = Boolean(readOnly || disabled)
  const [openId, setOpenId] = useState<string | null>(null)

  const add = (service: FormIntegrationInfo) => {
    const id = `c${createId().replace(/\W/g, '')}`
    const same = rows.filter((row) => row.type === service.type).length
    setValue([...rows, { id, type: service.type, name: same > 0 ? `${service.label} ${same + 1}` : service.label, values: {} }])
    setOpenId(id)
  }
  // "Connect Slack" in a form opens this page with `?add=slack`. A value set before Payload has
  // loaded the form would be lost.
  const starting = useFormInitializing()
  useEffect(() => {
    if (starting) return
    const url = new URL(window.location.href)
    const wanted = services.find((service) => service.type === url.searchParams.get('add'))
    if (!wanted || locked) return
    url.searchParams.delete('add')
    window.history.replaceState(window.history.state, '', url)
    add(wanted)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, when the form is ready
  }, [starting])

  const server = services.filter((service) => custom?.server.includes(service.type))
  return (
    <div className="field-type form-connections">
      {showError && errorMessage ? <Result ok={false}>{errorMessage}</Result> : null}
      {rows.length === 0 && server.length === 0 && <p className="form-service__hint">Nothing is connected yet. Add a service, paste its key, and save.</p>}
      {(rows.length > 0 || server.length > 0) && (
        <div className="form-services__list">
          {server.map((service) => (
            <div key={service.type} className="form-service">
              <div className="form-service__head form-service__head--fixed">
                <ServiceMark label={service.label} />
                <span className="form-service__title">
                  <span className="form-service__name">{service.label}</span>
                  <span className="form-service__state form-service__state--ok">Connected by the developer, in the server settings</span>
                </span>
              </div>
            </div>
          ))}
          {rows.map((row) => (
            <ConnectionRow
              key={row.id}
              row={row}
              service={services.find((service) => service.type === row.type)}
              stored={saved.find((item) => item.id === row.id) ?? null}
              path={`${path}.${row.id}`}
              locked={locked}
              modified={modified}
              open={openId === row.id}
              onToggle={() => setOpenId(openId === row.id ? null : row.id)}
              onChange={(next) => setValue(rows.map((item) => (item.id === next.id ? next : item)))}
              onRemove={() => setValue(rows.filter((item) => item.id !== row.id))}
            />
          ))}
        </div>
      )}
      {!locked && <ServiceChooser label="Add connection" services={services} onChoose={add} />}
    </div>
  )
}

type RowProps = {
  row: Row
  service: FormIntegrationInfo | undefined
  /** The row as the server has it. Null before the first save. */
  stored: FormConnectionView | null
  path: string
  locked: boolean
  modified: boolean
  open: boolean
  onToggle: () => void
  onChange: (row: Row) => void
  onRemove: () => void
}

function ConnectionRow({ row, service, stored, path, locked, modified, open, onToggle, onChange, onRemove }: RowProps) {
  const call = useIntegrationsCall()
  const [check, setCheck] = useState<{ busy: boolean; answer: AskAnswer | null }>({ busy: false, answer: null })
  const label = service?.label ?? row.type
  const status = stored?.status ?? {}
  const broken = Object.values(status).some((item) => item.state === 'unreadable')
  const changes = Object.values(row.values ?? {}).some((value) => typeof value === 'string' && value !== '') && !stored
  const state = broken ? 'The key cannot be read any more. Paste it again.' : stored ? 'Connected' : changes ? 'Save to connect' : 'Not saved yet'
  const setValue = (name: string, value: string | null | undefined) => {
    const values = { ...row.values }
    if (value === undefined) delete values[name]
    else values[name] = value
    onChange({ ...row, values })
  }
  const run = async () => {
    setCheck({ busy: true, answer: null })
    setCheck({ busy: false, answer: await call<AskAnswer>('/ask', { type: row.type, connection: row.id, want: 'check' }) })
  }

  return (
    <ServiceRow label={label} name={row.name || label} state={state} tone={broken || !stored ? 'warning' : 'ok'} open={open} onToggle={onToggle}>
      {service && !stored && service.setup.length > 0 && (
        <div className="form-service__setup">
          {service.setup.length === 1 ? (
            <p>{service.setup[0]}</p>
          ) : (
            <ol>
              {service.setup.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          {service.setupUrl && (
            <a className="form-service__link" href={service.setupUrl} target="_blank" rel="noopener noreferrer">
              Open {service.label}
            </a>
          )}
        </div>
      )}
      <TextInput
        label="Name"
        path={`${path}.name`}
        readOnly={locked}
        description="How people see it in their forms, for example the channel."
        value={row.name}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange({ ...row, name: event.target.value })}
      />
      {service?.credentials.map((credential) => (
        <CredentialField
          key={credential.name}
          credential={credential}
          path={`${path}.${credential.name}`}
          locked={locked}
          status={credential.secret === false ? undefined : status[credential.name]}
          value={row.values?.[credential.name]}
          onChange={(value) => setValue(credential.name, value)}
        />
      ))}
      {!service && <p className="form-service__hint">The site no longer offers this service.</p>}
      <div className="form-service__foot">
        {service?.checks && stored && (
          <Button buttonStyle="secondary" size="small" margin={false} disabled={check.busy || modified} onClick={() => void run()}>
            {check.busy ? 'Checking…' : 'Check connection'}
          </Button>
        )}
        {!locked && (
          <Button buttonStyle="secondary" size="small" margin={false} onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
      {service && !service.checks && stored && <p className="form-service__hint">To try it, open a form, add {label} under Integrations and click "Send a test".</p>}
      {check.answer && !modified && <Result ok={check.answer.ok}>{check.answer.ok ? (check.answer.detail ?? 'The connection works.') : check.answer.error}</Result>}
    </ServiceRow>
  )
}

function CredentialField({
  credential,
  path,
  locked,
  status,
  value,
  onChange,
}: {
  credential: FormIntegrationInfo['credentials'][number]
  path: string
  locked: boolean
  status: AiKeyStatus | undefined
  value: string | null | undefined
  onChange: (value: string | null | undefined) => void
}) {
  const [made, setMade] = useState(false)
  const shared = { label: credential.label, path, required: credential.required, readOnly: locked, placeholder: credential.placeholder, description: credential.description }
  const text = typeof value === 'string' ? value : ''
  if (credential.secret === false) {
    return <TextInput {...shared} value={text} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)} />
  }
  const stored = status?.state === 'set' || status?.state === 'unreadable'
  if (stored && value === undefined) {
    return (
      <div className="field-type form-service__saved">
        <span className="field-label">{credential.label}</span>
        <p>{status.state === 'set' ? (status.last4 ? `Saved, ends in …${status.last4}` : 'Saved') : 'Saved, but it cannot be read: the Payload secret changed.'}</p>
        {!locked && (
          <div className="form-service__foot">
            <Button buttonStyle="secondary" size="small" margin={false} onClick={() => onChange('')}>
              Replace
            </Button>
            {!credential.required && (
              <Button buttonStyle="secondary" size="small" margin={false} onClick={() => onChange(null)}>
                Clear
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="form-service__secret">
      {value === null ? (
        <p className="form-service__hint">{credential.label}: removed when you save.</p>
      ) : credential.multiline ? (
        <TextareaInput {...shared} rows={3} value={text} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)} />
      ) : (
        <TextInput
          {...shared}
          // A new secret shows until it is saved, because the person has to copy it.
          htmlAttributes={{ autoComplete: 'off', type: made ? 'text' : 'password' } as never}
          value={text}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            setMade(false)
            onChange(event.target.value)
          }}
        />
      )}
      {!locked && (credential.generate || stored) && (
        <div className="form-service__foot">
          {credential.generate && value !== null && (
            <Button
              buttonStyle="secondary"
              size="small"
              margin={false}
              onClick={() => {
                setMade(true)
                onChange(newSecret())
              }}
            >
              Make a secret
            </Button>
          )}
          {stored && (
            <Button buttonStyle="secondary" size="small" margin={false} onClick={() => onChange(undefined)}>
              Keep the saved one
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
