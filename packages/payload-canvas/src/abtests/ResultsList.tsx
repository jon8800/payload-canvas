// The numbers of each version, for the builder's inspector and the test's page in the admin. No
// hooks and no client code: both use it as it is. Its CSS: admin/editor/abtest/abtest.css.

import type { ReactNode } from 'react'

import { chanceText, changeText, percentText, type AbVersionResult } from './stats'

type ResultsListProps = {
  versions: readonly AbVersionResult[]
  /** The version ahead, marked in the list. */
  leader: string | null
  /** Too little data for a chance to mean anything. */
  early: boolean
  /** What goes under each version, in the same order. */
  actions?: readonly ReactNode[]
}

const count = (value: number) => value.toLocaleString('en-AU')

export function ResultsList({ versions, leader, early, actions }: ResultsListProps) {
  return (
    <ol className="builder-ab__versions">
      {versions.map((version, i) => (
        <li key={version.id} className="builder-ab__version" data-leader={version.id === leader || undefined}>
          <div className="builder-ab__version-head">
            <span className="builder-ab__letter" aria-hidden="true">
              {String.fromCharCode(65 + i)}
            </span>
            <span className="builder-ab__version-name">{version.label}</span>
            <span className="builder-ab__rate">{version.rate === null ? '\u2013' : percentText(version.rate)}</span>
            {version.change !== null && !early ? (
              <span className="builder-ab__change" data-up={version.change > 0 || undefined}>
                {changeText(version.change)}
              </span>
            ) : null}
          </div>
          <p className="builder-ab__counts">
            {count(version.visitors)} {version.visitors === 1 ? 'visitor' : 'visitors'}, {count(version.conversions)} reached the goal
          </p>
          {early || version.rate === null ? null : (
            <div className="builder-ab__chance">
              <span className="builder-ab__bar" aria-hidden="true">
                <span style={{ width: `${Math.round(version.best * 100)}%` }} />
              </span>
              <span>{chanceText(version.best)} chance to be the best</span>
            </div>
          )}
          {actions?.[i]}
        </li>
      ))}
    </ol>
  )
}
