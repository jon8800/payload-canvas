'use client'

// The integrations of one form: a list of services, each with its settings, the matched fields and
// "Send a test". The form builder's panel, the Form block on a page and Payload's own form editor
// all show this editor; they give it the value, the form's fields and a way to save.

import { Button, CheckboxInput, SelectInput, TextareaInput, TextInput } from '@payloadcms/ui'
import { useEffect, useMemo, useState, type ChangeEvent } from 'react'

import { createId } from '../../core/ids'
import { TICK_FIELD_TYPES } from '../../forms/answers'
import { mergeTag } from '../../forms/mergeTags'
import { connectionOf, integrationProblems, normalizeIntegrations, optionsWithDefaults } from '../../forms/integrations/config'
import { FIRST_WORD, guessSource, joinTargets, mappableFields, mappingTargets, OTHER_WORDS, fieldKind, resolveMapping, type MappedTarget } from '../../forms/integrations/mapping'
import type { AskAnswer, FormIntegrationsAnswer, TestAnswer } from '../../forms/integrations/shared'
import {
  needsConnection,
  type FormIntegrationConfig,
  type FormIntegrationInfo,
  type FormIntegrationTarget,
  type IntegrationFormField,
} from '../../forms/integrations/types'
import { useIntegrationsCall, useIntegrationsInfo } from './api'
import { Result, ServiceChooser, ServiceRow } from './parts'
import './integrations.css'

export type EditorField = IntegrationFormField & { options?: Array<{ label?: string | null; value?: string | null }> | null }

type Props = {
  readonly value: unknown
  readonly onChange: (value: FormIntegrationConfig[]) => void
  readonly fields: readonly EditorField[]
  readonly form: { id: string | null; title: string }
  readonly path: string
  readonly readOnly?: boolean
}

type Picked = { value?: unknown } | Array<{ value?: unknown }> | null
const pickedOne = (option: Picked): string => (Array.isArray(option) ? String(option[0]?.value ?? '') : String(option?.value ?? ''))
const pickedMany = (option: Picked): string[] => (Array.isArray(option) ? option.map((item) => String(item.value)) : option ? [String(option.value)] : [])

/** The value of "none" and "always" in the selects: Payload's select shows an empty value as not chosen. No id or field has it. */
const NONE = '*'

export function IntegrationsEditor({ value, onChange, fields, form, path, readOnly }: Props) {
  const { info, error } = useIntegrationsInfo()
  const [openId, setOpenId] = useState<string | null>(null)
  if (!info) return error ? <Result ok={false}>{error}</Result> : <p className="form-service__hint">Loading the integrations…</p>

  const parsed = normalizeIntegrations(value, info.integrations)
  const list = parsed.ok ? parsed.list : []
  const change = (next: FormIntegrationConfig) => onChange(list.map((item) => (item.id === next.id ? next : item)))

  const add = (service: FormIntegrationInfo) => {
    const own = info.connections.filter((connection) => connection.type === service.type)
    const id = `i${createId().replace(/\W/g, '')}`
    // The connection is named from the start, so a second one added later changes nothing here.
    onChange([...list, { id, type: service.type, ...(needsConnection(service) && own[0] ? { connection: own[0].id } : {}) }])
    setOpenId(id)
  }

  return (
    <div className="form-services">
      {!parsed.ok && <Result ok={false}>{parsed.error}</Result>}
      {list.length === 0 && <p className="form-service__hint">Get each answer in Slack, add people to Mailchimp, or send answers to another service.</p>}
      {list.length > 0 && (
        <div className="form-services__list">
          {list.map((config) => (
            <IntegrationRow
              key={config.id}
              config={config}
              info={info}
              fields={fields}
              form={form}
              path={`${path}.${config.id}`}
              readOnly={readOnly}
              open={openId === config.id}
              onToggle={() => setOpenId(openId === config.id ? null : config.id)}
              onChange={change}
              onRemove={() => onChange(list.filter((item) => item.id !== config.id))}
            />
          ))}
        </div>
      )}
      {!readOnly && <ServiceChooser label="Add integration" services={info.integrations} onChoose={add} />}
    </div>
  )
}

type RowProps = {
  config: FormIntegrationConfig
  info: FormIntegrationsAnswer
  fields: readonly EditorField[]
  form: Props['form']
  path: string
  readOnly?: boolean
  open: boolean
  onToggle: () => void
  onChange: (next: FormIntegrationConfig) => void
  onRemove: () => void
}

/** The config without empty parts, so a cleared setting leaves nothing behind. */
function tidy(config: FormIntegrationConfig): FormIntegrationConfig {
  const next = { ...config }
  if (next.options && Object.keys(next.options).length === 0) delete next.options
  if (next.mapping && Object.keys(next.mapping).length === 0) delete next.mapping
  if (!next.connection) delete next.connection
  if (!next.onlyIf) delete next.onlyIf
  if (next.enabled !== false) delete next.enabled
  return next
}

function IntegrationRow({ config, info, fields, form, path, readOnly, open, onToggle, onChange, onRemove }: RowProps) {
  const service = info.integrations.find((item) => item.type === config.type)
  const problems = integrationProblems(config, service, info.connections, fields)
  const off = config.enabled === false
  const label = service?.label ?? config.type
  const connections = info.connections.filter((item) => item.type === config.type)
  const connection = service ? connectionOf(config, service, info.connections) : null
  const state = off ? 'Off' : problems[0] ? problems[0].message : connection && connections.length > 1 ? `Ready · ${connection.name}` : 'Ready'
  const set = (patch: Partial<FormIntegrationConfig>) => onChange(tidy({ ...config, ...patch }))

  return (
    <ServiceRow label={label} name={label} state={state} tone={off ? 'off' : problems.length > 0 ? 'warning' : 'ok'} open={open} onToggle={onToggle}>
      {service ? (
        <Settings config={config} service={service} info={info} fields={fields} form={form} path={path} readOnly={readOnly} set={set} connectionId={connection?.ready ? connection.id : null} problems={problems} />
      ) : (
        <p className="form-service__hint">The site no longer offers this service. Remove it, or ask the developer to add it again.</p>
      )}
      {!readOnly && (
        <div className="form-service__foot">
          <Button buttonStyle="secondary" size="small" margin={false} onClick={() => set({ enabled: off ? undefined : false })}>
            {off ? 'Turn on' : 'Turn off'}
          </Button>
          <Button buttonStyle="secondary" size="small" margin={false} onClick={onRemove}>
            Remove
          </Button>
        </div>
      )}
    </ServiceRow>
  )
}

type SettingsProps = Pick<RowProps, 'config' | 'info' | 'fields' | 'form' | 'path' | 'readOnly'> & {
  service: FormIntegrationInfo
  set: (patch: Partial<FormIntegrationConfig>) => void
  /** The working connection, or null. */
  connectionId: string | null
  problems: ReturnType<typeof integrationProblems>
}

function Settings({ config, service, info, fields, form, path, readOnly, set, connectionId, problems }: SettingsProps) {
  const connections = info.connections.filter((item) => item.type === config.type)
  const required = needsConnection(service)
  const connect = problems.find((problem) => problem.code === 'connect')
  const settings = info.settingsUrl
  const options = optionsWithDefaults(service, config.options)
  const setOption = (name: string, value: unknown) => {
    const next = { ...config.options, [name]: value }
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) delete next[name]
    set({ options: next })
  }
  const ticks = fields.filter((field) => field.name && TICK_FIELD_TYPES.has(field.blockType))

  return (
    <>
      {connect && (
        <div className="form-service__notice">
          <p>
            {config.connection ? `${connect.message} ` : ''}
            {settings ? `Add your ${service.label} key once, then every form can use it.` : 'Ask an admin to connect it under "Form integrations".'}
          </p>
          {settings && (
            <Button el="anchor" url={`${settings}?add=${encodeURIComponent(service.type)}`} newTab buttonStyle="primary" size="small" margin={false}>
              Connect {service.label}
            </Button>
          )}
        </div>
      )}
      {(connections.length > 1 || (connections.length > 0 && (!required || problems.some((problem) => problem.code === 'choose')))) && (
        <SelectInput
          label={required ? 'Connection' : 'Saved webhook'}
          name={`${path}.connection`}
          path={`${path}.connection`}
          isClearable={false}
          readOnly={readOnly}
          options={[...(required ? [] : [{ label: 'None, I paste the address here', value: NONE }]), ...connections.map((item) => ({ label: item.name, value: item.id }))]}
          value={config.connection ?? connectionId ?? (required ? '' : NONE)}
          onChange={(option: Picked) => set({ connection: pickedOne(option) === NONE ? undefined : pickedOne(option) || undefined })}
        />
      )}
      {service.options.map((option) => {
        if (option.withoutConnection && config.connection) return null
        const at = `${path}.${option.name}`
        const value = options[option.name]
        const shared = { label: option.label, path: at, required: option.required, readOnly, description: option.description, placeholder: option.placeholder }
        switch (option.type) {
          case 'checkbox':
            return (
              <div key={option.name} className="form-service__check">
                <CheckboxInput id={`field-${at.replace(/\W/g, '__')}`} name={at} label={option.label} checked={value === true} readOnly={readOnly} onToggle={(event: ChangeEvent<HTMLInputElement>) => setOption(option.name, event.target.checked)} />
                {option.description && <p className="form-service__hint">{option.description}</p>}
              </div>
            )
          case 'textarea':
            return <TextareaInput key={option.name} {...shared} rows={3} value={typeof value === 'string' ? value : ''} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setOption(option.name, event.target.value)} />
          case 'tags':
            return <TagsInput key={option.name} {...shared} value={value} onChange={(next) => setOption(option.name, next)} />
          case 'select':
            return (
              <ChoiceField
                key={option.name}
                option={option}
                path={at}
                type={service.type}
                connection={connectionId}
                readOnly={readOnly}
                value={value}
                onChange={(next) => setOption(option.name, next)}
              />
            )
          default: {
            const text = typeof value === 'string' ? value : ''
            return (
              <div key={option.name}>
                <TextInput {...shared} value={text} onChange={(event: ChangeEvent<HTMLInputElement>) => setOption(option.name, event.target.value)} />
                {option.mergeTags && !readOnly && (
                  <p className="form-service__hint form-service__tags">
                    Insert an answer:
                    {mappableFields(fields).map((field) => (
                      <button key={field.name} type="button" className="form-service__link" onClick={() => setOption(option.name, `${text}${text && !text.endsWith(' ') ? ' ' : ''}${mergeTag(field.name)}`)}>
                        {field.label}
                      </button>
                    ))}
                  </p>
                )}
              </div>
            )
          }
        }
      })}
      {(service.targets.length > 0 || service.loadsTargets) && <Mapping config={config} service={service} fields={fields} path={path} connection={connectionId} readOnly={readOnly} set={set} options={options} />}
      {(ticks.length > 0 || config.onlyIf) && (
        <SelectInput
          label="When to send"
          name={`${path}.onlyIf`}
          path={`${path}.onlyIf`}
          isClearable={false}
          readOnly={readOnly}
          options={[
            { label: 'Every answer', value: NONE },
            ...ticks.map((field) => ({ label: `Only when "${field.label}" is ticked`, value: field.name })),
            ...(config.onlyIf && !ticks.some((field) => field.name === config.onlyIf) ? [{ label: `${config.onlyIf} (not in this form)`, value: config.onlyIf }] : []),
          ]}
          value={config.onlyIf ?? NONE}
          onChange={(option: Picked) => set({ onlyIf: pickedOne(option) === NONE ? undefined : pickedOne(option) || undefined })}
        />
      )}
      {!readOnly && <SendTest config={config} service={service} info={info} fields={fields} form={form} path={path} ready={problems.length === 0} />}
    </>
  )
}

/** Tags as text with commas. The text stays as typed; the list follows it. */
function TagsInput({ value, onChange, ...input }: { value: unknown; onChange: (value: string[]) => void; label: string; path: string; required?: boolean; readOnly?: boolean; description?: string; placeholder?: string }) {
  const list = Array.isArray(value) ? value.map(String) : []
  const key = list.join(', ')
  const [draft, setDraft] = useState({ key, text: key })
  if (draft.key !== key) setDraft({ key, text: key })
  return (
    <TextInput
      {...input}
      placeholder={input.placeholder ?? 'Newsletter, Website'}
      description={`${input.description ?? ''} Separate them with commas.`.trim()}
      value={draft.text}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        const text = event.target.value
        const next = [...new Set(text.split(',').map((item) => item.trim()).filter(Boolean))]
        setDraft({ key: next.join(', '), text })
        onChange(next)
      }}
    />
  )
}

type Asked<T> = { key: string; data: T | null; error: string | null }

/** Asks the service again when `key` changes. Nothing is asked without a key. */
function useAsk<T>(key: string | null, body: () => unknown, pick: (answer: Extract<AskAnswer, { ok: true }>) => T): { data: T | null; error: string | null; loading: boolean; retry: () => void } {
  const call = useIntegrationsCall()
  const [turn, setTurn] = useState(0)
  const [state, setState] = useState<Asked<T> | null>(null)
  const wanted = key === null ? null : `${key}#${turn}`
  useEffect(() => {
    if (wanted === null) return
    let gone = false
    void call<AskAnswer>('/ask', body()).then((answer) => {
      if (gone) return
      setState(answer.ok ? { key: wanted, data: pick(answer as Extract<AskAnswer, { ok: true }>), error: null } : { key: wanted, data: null, error: answer.error })
    })
    return () => {
      gone = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `wanted` stands for the body
  }, [wanted, call])
  const current = state && state.key === wanted ? state : null
  return { data: current?.data ?? null, error: current?.error ?? null, loading: wanted !== null && !current, retry: () => setTurn(turn + 1) }
}

function ChoiceField({
  option,
  path,
  type,
  connection,
  readOnly,
  value,
  onChange,
}: {
  option: FormIntegrationInfo['options'][number]
  path: string
  type: string
  connection: string | null
  readOnly?: boolean
  value: unknown
  onChange: (value: unknown) => void
}) {
  const asked = useAsk(option.loads && connection ? `${type}:${connection}:${option.name}` : null, () => ({ type, connection, option: option.name }), (answer) => answer.choices ?? [])
  const choices = option.loads ? asked.data : (option.choices ?? [])
  const list = Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? [value] : []
  // A chosen value that is not in the list (gone from the service, or not loaded) stays visible.
  const extra = list.filter((item) => !choices?.some((choice) => choice.value === item)).map((item) => ({ label: asked.loading || !choices ? item : `${item} (not found)`, value: item }))
  // One audience is the usual case: nothing to choose.
  const only = option.required && list.length === 0 && choices?.length === 1 ? choices[0]!.value : null
  useEffect(() => {
    if (only && !readOnly) onChange(option.hasMany ? [only] : only)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per single choice
  }, [only])

  return (
    <div>
      <SelectInput
        label={option.label}
        name={path}
        path={path}
        required={option.required}
        readOnly={readOnly || (option.loads && !connection)}
        hasMany={option.hasMany}
        isClearable={!option.required}
        options={[...(choices ?? []), ...extra]}
        placeholder={asked.loading ? 'Loading…' : option.loads && !connection ? 'Connect first' : undefined}
        description={option.description}
        value={option.hasMany ? list : (list[0] ?? '')}
        onChange={(picked: Picked) => onChange(option.hasMany ? pickedMany(picked) : pickedOne(picked))}
      />
      {asked.error && (
        <div className="form-service__retry">
          <Result ok={false}>{asked.error}</Result>
          <Button buttonStyle="secondary" size="small" margin={false} onClick={asked.retry}>
            Try again
          </Button>
        </div>
      )}
      {choices?.length === 0 && !asked.error && <p className="form-service__hint">There is nothing to choose yet. Make one in the service first.</p>}
    </div>
  )
}

/** The value of "Do not send" in the select. No field can have this name. */
const NOTHING = '-'

/** The form's fields as sources. A name field also offers its first word and the rest. */
function sourceOptions(fields: readonly EditorField[]): Array<{ label: string; value: string }> {
  return mappableFields(fields).flatMap((field) => [
    { label: field.label, value: field.name },
    ...(fieldKind(field) === 'fullName'
      ? [
          { label: `${field.label} (first word)`, value: `${field.name}${FIRST_WORD}` },
          { label: `${field.label} (rest)`, value: `${field.name}${OTHER_WORDS}` },
        ]
      : []),
  ])
}

function Mapping({ config, service, fields, path, connection, readOnly, set, options }: Pick<SettingsProps, 'config' | 'service' | 'fields' | 'path' | 'readOnly' | 'set'> & { connection: string | null; options: Record<string, unknown> }) {
  const [added, setAdded] = useState<string[]>([])
  const key = service.loadsTargets && connection ? `${service.type}:${connection}:targets:${JSON.stringify(config.options ?? {})}` : null
  const asked = useAsk(key, () => ({ type: service.type, connection, want: 'targets', options }), (answer) => answer.targets ?? [])
  const targets = useMemo(() => mappingTargets(joinTargets(service.targets, asked.data ?? []), config.mapping), [service.targets, asked.data, config.mapping])
  const main = new Set(service.targets.map((target) => target.key))
  const shown = (target: FormIntegrationTarget) => main.has(target.key) || config.mapping?.[target.key] !== undefined || added.includes(target.key)
  const rows = resolveMapping(targets.filter(shown), fields, config.mapping)
  const more = targets.filter((target) => !shown(target))
  const choices = sourceOptions(fields)
  const changed = Object.keys(config.mapping ?? {}).length > 0

  const setSource = ({ target }: MappedTarget, source: string) => set({ mapping: { ...config.mapping, [target.key]: source === NOTHING ? false : source } })

  return (
    <fieldset className="form-service__mapping">
      <legend>What goes where</legend>
      <p className="form-service__hint">
        {changed ? 'Changed by hand. ' : `Matched for you. Change a line when it is wrong.`}
        {changed && !readOnly && (
          <button type="button" className="form-service__link" onClick={() => set({ mapping: undefined })}>
            Match again
          </button>
        )}
      </p>
      {rows.map((row) => (
        // `SelectInput` takes no `aria-labelledby`: the group carries the name.
        <fieldset key={row.target.key} className="form-service__pair" aria-labelledby={`${path}-${row.target.key}-label`}>
          <span className="form-service__pair-label" id={`${path}-${row.target.key}-label`}>
            {row.target.label}
            {row.target.required ? <span className="form-service__required"> *</span> : null}
          </span>
          <SelectInput
            name={`${path}.map.${row.target.key}`}
            path={`${path}.map.${row.target.key}`}
            isClearable={false}
            readOnly={readOnly}
            options={[
              { label: 'Do not send', value: NOTHING },
              ...choices,
              ...(row.source && !choices.some((choice) => choice.value === row.source) ? [{ label: `${row.source} (not in this form)`, value: row.source }] : []),
            ]}
            value={row.source ?? NOTHING}
            onChange={(option: Picked) => setSource(row, pickedOne(option))}
          />
        </fieldset>
      ))}
      {!readOnly && more.length > 0 && (
        <SelectInput
          name={`${path}.more`}
          path={`${path}.more`}
          isClearable={false}
          placeholder={`Add another ${service.label} field`}
          options={more.map((target) => ({ label: target.label, value: target.key }))}
          value=""
          onChange={(option: Picked) => {
            const target = more.find((item) => item.key === pickedOne(option))
            if (!target) return
            setAdded([...added, target.key])
            const guess = guessSource(target, fields)
            if (guess) set({ mapping: { ...config.mapping, [target.key]: guess } })
          }}
        />
      )}
      {asked.error && <Result ok={false}>{asked.error}</Result>}
    </fieldset>
  )
}

function SendTest({ config, service, info, fields, form, path, ready }: Pick<SettingsProps, 'config' | 'service' | 'info' | 'fields' | 'form' | 'path'> & { ready: boolean }) {
  const call = useIntegrationsCall()
  const [email, setEmail] = useState(info.userEmail ?? '')
  const [state, setState] = useState<{ busy: boolean; answer: TestAnswer | null }>({ busy: false, answer: null })
  const contact = service.targets.some((target) => target.kind === 'email')

  const send = async () => {
    setState({ busy: true, answer: null })
    const answer = await call<TestAnswer>('/test', { integration: config, fields, form: form.id, title: form.title, email })
    setState({ busy: false, answer })
  }

  return (
    <div className="form-service__test">
      {contact && (
        <TextInput
          label="Email address for the test"
          path={`${path}.testEmail`}
          description={`The test really adds this address to ${service.label}.`}
          value={email}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setEmail(event.target.value)}
        />
      )}
      <Button buttonStyle="secondary" size="small" margin={false} disabled={!ready || state.busy || (contact && !email.trim())} onClick={() => void send()}>
        {state.busy ? 'Sending…' : 'Send a test'}
      </Button>
      {!ready && <p className="form-service__hint">Finish the settings above to send a test.</p>}
      {state.answer && <Result ok={state.answer.ok}>{state.answer.ok ? state.answer.detail : state.answer.error}</Result>}
    </div>
  )
}
