'use client'

// The top bar's "Check page" button and the checks panel. The panel's code loads when it opens.

import { useConfig } from '@payloadcms/ui'
import { lazy, Suspense, useEffect } from 'react'

import { Icon } from '../icons'
import { useRuntime } from '../runtime'
import { useStyleTokens, withFallback } from '../styles/tokens'
import { useValueSelector } from '../valueStore'
import { checksState, closeChecks, openChecks, setChecksSetup, shownChecks } from './state'
import { seoFieldsOf } from './seo'

const ChecksPanel = lazy(() => import('./ChecksPanel').then((m) => ({ default: m.ChecksPanel })))

export function ChecksButton() {
  const runtime = useRuntime()
  const { getEntityConfig } = useConfig()
  const { collection } = runtime.doc.meta.get()
  const { tokens } = useStyleTokens(runtime.config.tokensEndpoint)
  useEffect(() => {
    const configOf = (slug: string) => getEntityConfig({ collectionSlug: slug }) as { fields?: unknown[]; admin?: { useAsTitle?: string } } | null
    setChecksSetup(runtime, {
      tokens: withFallback(tokens),
      seo: seoFieldsOf(configOf(collection)?.fields ?? []),
      titleOf: (slug) => configOf(slug)?.admin?.useAsTitle ?? null,
    })
  }, [runtime, getEntityConfig, collection, tokens])
  const state = checksState(runtime)
  const open = useValueSelector(state, (s) => s.open)
  // The count of the last run, so the button says what is left while the panel is closed.
  const count = useValueSelector(state, (s) => shownChecks(runtime, s).filter((c) => c.level === 'problem' && !s.fixed.has(c.id)).length)
  const label = count > 0 ? `Check the page. ${count} ${count === 1 ? 'problem' : 'problems'}` : 'Check the page'
  return (
    <>
      <button
        type="button"
        className="builder-editor__icon-button builder-checks__button"
        aria-label={label}
        aria-expanded={open}
        data-tooltip={label}
        onClick={() => (open ? closeChecks(runtime) : openChecks(runtime))}
      >
        <Icon name="checklist" />
        {count > 0 && !open && <span className="builder-checks__dot" aria-hidden="true" />}
      </button>
      {open && (
        <Suspense fallback={null}>
          <ChecksPanel />
        </Suspense>
      )}
    </>
  )
}
