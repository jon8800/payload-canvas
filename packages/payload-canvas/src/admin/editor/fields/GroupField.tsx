'use client'

import { useId, useState, type ReactNode } from 'react'
import type { Field } from 'payload'

import { Icon } from '../icons'
import { RenderBlockFields } from '../renderField'
import { Tabs } from '../ui/Tabs'

type Props = {
  readonly fields: Field[]
  readonly label: string
  readonly description?: string
  /** No heading and no indent: a section around the group already names it. */
  readonly plain?: boolean
  readonly path: string
  readonly value: unknown
  /** The whole group object, or `undefined` when every sub-field is empty. */
  readonly onChange: (value: Record<string, unknown> | undefined) => void
}

/**
 * A heading button that opens and closes the content under it. The height animates both ways
 * (`grid-template-rows` from `0fr` to `1fr`, see `.builder-fold`); a `<details>` element closes
 * at once in most browsers. Closed content stays mounted but inert, as in a closed `<details>`.
 * `open`: open at first.
 */
function Fold({
  open: initial,
  className,
  headClassName,
  head,
  children,
}: {
  readonly open: boolean
  readonly className: string
  readonly headClassName: string
  readonly head: ReactNode
  readonly children: ReactNode
}) {
  const [open, setOpen] = useState(initial)
  const id = useId()
  return (
    <div className={className} data-open={open || undefined}>
      <button type="button" className={headClassName} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {head}
      </button>
      <div id={id} className="builder-fold" inert={!open}>
        <div className="builder-fold__inner">{children}</div>
      </div>
    </div>
  )
}

/**
 * Fields that share the parent's data, under a small heading: a collapsible, or one of several
 * unnamed tabs. Looks like a group, but stores nothing of its own. `collapsed`: a collapsible with
 * `admin.initCollapsed` starts folded, and its heading (with a chevron) opens it.
 */
export function FieldSection({
  label,
  description,
  collapsed,
  children,
}: {
  readonly label: string
  readonly description?: string
  readonly collapsed?: boolean
  readonly children: ReactNode
}) {
  if (collapsed !== undefined) {
    return (
      <Fold
        open={!collapsed}
        className="builder-field-group builder-field-group--fold"
        headClassName="builder-field-group__label builder-field-group__toggle"
        head={
          <>
            <Icon name="chevronDown" size={12} className="builder-field-group__chevron" />
            {label}
          </>
        }
      >
        {description && <p className="builder-field-group__description">{description}</p>}
        <div className="builder-field-group__fields">{children}</div>
      </Fold>
    )
  }
  return (
    <fieldset className="builder-field-group">
      <legend className="builder-field-group__label">{label}</legend>
      <div className="builder-field-group__fields">{children}</div>
    </fieldset>
  )
}

/** A named group: a small heading over its sub-fields, which edit one nested object. */
export function GroupField({ fields, label, description, plain, path, value, onChange }: Props) {
  if (plain) {
    return (
      <div className="builder-field-group builder-field-group--plain">
        {description && <p className="builder-field-group__description">{description}</p>}
        <div className="builder-field-group__fields">
          <RenderBlockFields fields={fields} data={value} path={path} onChange={onChange} />
        </div>
      </div>
    )
  }
  return (
    <fieldset className="builder-field-group">
      <legend className="builder-field-group__label">{label}</legend>
      {description && <p className="builder-field-group__description">{description}</p>}
      <div className="builder-field-group__fields">
        <RenderBlockFields fields={fields} data={value} path={path} onChange={onChange} />
      </div>
    </fieldset>
  )
}

/** The tab each set of tabs showed last, by its tab labels: moving to another field keeps the tab. */
const chosenTabs = new Map<string, string>()

/**
 * A Payload `tabs` field with several tabs: a tab strip, then the fields of the chosen tab.
 * `render` gives the content of one tab (by index). The choice stays while the editor is open.
 */
export function FieldTabs({ labels, path, render }: { readonly labels: string[]; readonly path: string; readonly render: (index: number) => ReactNode }) {
  const key = labels.join('\u0000')
  const [chosen, setChosen] = useState(() => chosenTabs.get(key) ?? labels[0])
  const index = Math.max(0, labels.indexOf(chosen))
  const panelId = (label: string) => `${path.replace(/\W/g, '_')}-tab-${labels.indexOf(label)}`
  return (
    <div className="builder-field-tabs">
      <Tabs
        variant="segmented"
        value={labels[index]}
        options={labels.map((label) => ({ id: label, label }))}
        panelId={panelId}
        onChange={(label) => {
          chosenTabs.set(key, label)
          setChosen(label)
        }}
      />
      <div className="builder-field-tabs__panel" id={panelId(labels[index])} role="tabpanel" aria-label={labels[index]}>
        {render(index)}
      </div>
    </div>
  )
}

/**
 * A section of a settings panel (form settings): a heading that opens and closes it, over its
 * fields. `open`: open at first.
 */
export function PanelSection({ label, open = false, children }: { readonly label: string; readonly open?: boolean; readonly children: ReactNode }) {
  return (
    <Fold
      open={open}
      className="builder-panel-section"
      headClassName="builder-panel-section__head"
      head={
        <>
          <span>{label}</span>
          <Icon name="chevronDown" size={14} className="builder-panel-section__chevron" />
        </>
      }
    >
      <div className="builder-panel-section__fields">{children}</div>
    </Fold>
  )
}
