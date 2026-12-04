'use client'

// The keyboard shortcuts in groups, with a link to the guide: the top bar's shortcut help shows
// `ShortcutList`, the inspector's empty state shows a few of them as `ShortcutTips`.

import { Icon } from './icons'
import { useRuntime } from './runtime'
import { GUIDE_URL, shortcutGroups, shortcutList, type Shortcut, type ShortcutId, type ShortcutOptions } from './shortcuts'
import './shortcutList.scss'

function ShortcutRows({ items, short = false }: { items: Shortcut[]; short?: boolean }) {
  return (
    <dl className="builder-shortcuts__rows">
      {items.map((item) => (
        <div key={item.id} className="builder-editor__help-row">
          <dt>{short ? (item.short ?? item.label) : item.label}</dt>
          <dd>
            {item.keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** "Read the guide": the user guide in a new tab. */
export function GuideLink() {
  return (
    <a className="builder-shortcuts__link" href={GUIDE_URL} target="_blank" rel="noopener noreferrer">
      <Icon name="book" size={14} />
      Read the guide
      <span className="builder-shortcuts__sr">(opens in a new tab)</span>
    </a>
  )
}

/** Every shortcut, in groups (Select, Edit, Copy and paste, Panels and page, Comments), and the guide link. */
export function ShortcutList(options: ShortcutOptions) {
  return (
    <div className="builder-shortcuts">
      <div className="builder-shortcuts__groups">
        {shortcutGroups(options).map((group) => (
          <section key={group.title} className="builder-shortcuts__group" aria-label={group.title}>
            <h3 className="builder-shortcuts__title">{group.title}</h3>
            <ShortcutRows items={group.items} />
          </section>
        ))}
      </div>
      <div className="builder-shortcuts__links">
        <GuideLink />
      </div>
    </div>
  )
}

/**
 * A few shortcuts with short labels, for the inspector's empty state, then "All shortcuts" (opens
 * the top bar's shortcut help) and the guide link. `ids` picks the shortcuts, in this order.
 */
export function ShortcutTips({ ids, ...options }: ShortcutOptions & { ids: readonly ShortcutId[] }) {
  const runtime = useRuntime()
  const all = shortcutList(options)
  const items = ids.map((id) => all.find((item) => item.id === id)).filter((item): item is Shortcut => item !== undefined)
  return (
    <div className="builder-shortcuts builder-shortcuts--tips">
      <ShortcutRows items={items} short />
      <div className="builder-shortcuts__links">
        <button type="button" className="builder-shortcuts__link" aria-keyshortcuts="?" onClick={() => runtime.help.set(true)}>
          <Icon name="keyboard" size={14} />
          All shortcuts
        </button>
        <GuideLink />
      </div>
    </div>
  )
}
