'use client'

// Publish and Unpublish in the list's selection bar of a builder collection.
//
// Builder collections set `disableBulkEdit`, because the write gate refuses Payload's bulk update
// (live/writeGate.ts). Payload then hides Edit, Publish and Unpublish together. This component
// gives Publish and Unpublish back: the same labels, confirm modal and toasts as Payload's own
// PublishMany and UnpublishMany, but each document is saved by ID (bulkStatus.ts).
//
// Payload has no slot inside its selection bar. The component is a `beforeListTable` component (it
// needs the list's selection, which only exists inside the list view). It moves its buttons into
// Payload's bar ("3 selected — Publish Unpublish Delete"), so they sit where Payload's own are.
// When the bar is not there, the buttons show in a bar of their own above the table.

import { Button, ConfirmationModal, parseSearchParams, toast, useAuth, useConfig, useListDrawerContext, useLocale, useModal, useRouteCache, useSelection, useTranslation } from '@payloadcms/ui'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { Where } from 'payload'
import { mergeListSearchAndWhere } from 'payload/shared'
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { changeStatus, offersStatusActions, statusWhere, type StatusAction, type StatusRequest } from './bulkStatus'
import './bulkStatus.scss'

const ACTIONS: StatusAction[] = ['publish', 'unpublish']

/** Payload's translation keys of each action: the same text as PublishMany and UnpublishMany. */
const TEXT = {
  publish: { label: 'version:publish', heading: 'version:confirmPublish', body: 'version:aboutToPublishSelection', confirming: 'version:publishing' },
  unpublish: { label: 'version:unpublish', heading: 'version:confirmUnpublish', body: 'version:aboutToUnpublishSelection', confirming: 'version:unpublishing' },
} as const

/** Where the buttons go: an element inside Payload's selection bar. `bare`: the bar has no actions group yet. */
type Host = { element: HTMLElement; bare: boolean }

/**
 * Payload's selection bar of `list` (in the list header, or at the bottom of the screen on a
 * phone), with an element of ours inside it, before Delete. Null without a bar.
 */
function placeHost(list: HTMLElement, current: Host | null): Host | null {
  const bar = [...list.querySelectorAll<HTMLElement>('.list-selection')].find((el) => !el.closest('.canvas-bulk-status'))
  if (!bar) return null
  if (current && bar.contains(current.element)) return current
  // Payload's actions group (Delete). The group with "Select all" is another one.
  const group = [...bar.querySelectorAll<HTMLElement>('.list-selection__actions')].filter((el) => !el.querySelector('#select-all-across-pages')).at(-1)
  const element = document.createElement('span')
  element.className = 'canvas-bulk-status__host'
  if (group) group.prepend(element)
  else bar.append(element)
  return { element, bare: !group }
}

/** A collection label in the admin's language. The client config holds text, or one text per language. */
function labelText(label: unknown, language: string): string {
  if (typeof label === 'string') return label
  if (!label || typeof label !== 'object') return ''
  const texts = label as Record<string, unknown>
  return String(texts[language] ?? Object.values(texts)[0] ?? '')
}

type Props = { collectionSlug?: string }

export function BulkStatusActions({ collectionSlug }: Props) {
  const { count, selectAll, selectedIDs, toggleAll } = useSelection()
  const { permissions } = useAuth()
  const { config, getEntityConfig } = useConfig()
  const { isInDrawer } = useListDrawerContext()
  const { code: locale } = useLocale()
  const { openModal } = useModal()
  const { clearRouteCache } = useRouteCache()
  const { i18n, t } = useTranslation()
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const anchor = useRef<HTMLSpanElement>(null)
  const placed = useRef<Host | null>(null)
  const [host, setHost] = useState<Host | null>(null)

  const collection = collectionSlug ? getEntityConfig({ collectionSlug }) : undefined
  const offered =
    Boolean(collection) &&
    !isInDrawer &&
    // The trash view offers Restore and Delete only, as in Payload.
    !(collection?.trash && pathname.endsWith('/trash')) &&
    offersStatusActions({ drafts: collection?.versions?.drafts, canUpdate: permissions?.collections?.[collectionSlug ?? '']?.update })
  const shown = offered && count > 0

  // While rows are ticked: keep our element in Payload's bar. Payload draws the bar in the same
  // pass that ticks the first row, and draws another one when the screen crosses the small
  // breakpoint or the list is grouped, so the list is watched for changes.
  useLayoutEffect(() => {
    const list = anchor.current?.closest<HTMLElement>('.collection-list')
    if (!shown || !list) return
    const place = () => {
      const next = placeHost(list, placed.current)
      if (next === placed.current) return
      placed.current?.element.remove()
      placed.current = next
      setHost(next)
    }
    place()
    const observer = new MutationObserver(place)
    observer.observe(list, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      placed.current?.element.remove()
      placed.current = null
    }
  }, [shown])

  if (!offered || !collection || !collectionSlug) return null

  const plural = labelText(collection.labels.plural, i18n.language)
  const singular = labelText(collection.labels.singular, i18n.language)
  const selectingAll = selectAll === 'allAvailable'
  const modalSlug = (action: StatusAction) => `canvas-${action}-${collectionSlug}`
  const failuresToast = `canvas-bulk-status-${collectionSlug}`

  const request: StatusRequest = (path, init) =>
    fetch(`${config.serverURL ?? ''}${config.routes.api}/${collectionSlug}${path}`, {
      credentials: 'include',
      headers: { 'Accept-Language': i18n.language, 'Content-Type': 'application/json' },
      ...init,
    })

  const run = async (action: StatusAction) => {
    // The list of failures of an earlier run stays until closed. A new run replaces it.
    toast.dismiss(failuresToast)
    const list = parseSearchParams(searchParams)
    const search = typeof list.search === 'string' ? list.search : undefined
    const result = await changeStatus({
      action,
      where: statusWhere({
        action,
        ids: selectedIDs,
        selectAll: selectingAll,
        listWhere: list.where as Where | undefined,
        searchWhere: search ? mergeListSearchAndWhere({ collectionConfig: collection, search }) : undefined,
      }),
      request,
      locale,
      titleField: collection.admin?.useAsTitle,
      unknownError: t('error:unknown'),
    })
    if (result.error) {
      toast.error(result.error)
      return
    }
    const changed = result.changed.length
    const failed = result.failed.length
    if (failed === 0 || changed > 0) toast.success(t('general:updatedCountSuccessfully', { count: changed, label: changed === 1 ? singular : plural }))
    if (failed > 0) {
      const total = changed + failed
      // Stays until closed: the list of documents takes longer to read than a toast lasts.
      toast.error(t('error:unableToUpdateCount', { count: failed, label: total === 1 ? singular : plural, total }), {
        id: failuresToast,
        duration: Infinity,
        description: (
          <ul className="canvas-bulk-status__failures">
            {result.failed.map((failure) => (
              <li key={failure.id}>
                {failure.title}: {failure.message}
              </li>
            ))}
          </ul>
        ),
      })
    }
    // Nothing was saved and some failed: the rows stay ticked, as in Payload.
    if (changed === 0 && failed > 0) return
    // As Payload does after a bulk update: back to the first page, fresh rows, nothing ticked.
    const params = new URLSearchParams(searchParams.toString())
    params.delete('page')
    if (selectingAll) params.set('page', '1')
    router.replace(params.size > 0 ? `?${params}` : pathname)
    clearRouteCache()
    toggleAll()
  }

  const buttons = ACTIONS.map((action) => (
    <Button aria-label={t(TEXT[action].label)} buttonStyle="none" className="list-selection__button" key={action} onClick={() => openModal(modalSlug(action))}>
      {t(TEXT[action].label)}
    </Button>
  ))
  const group = (
    <div className="list-selection__actions" key="actions">
      {buttons}
    </div>
  )

  return (
    <>
      <span hidden ref={anchor} />
      {shown && host && createPortal(host.bare ? [<span key="dash">—</span>, group] : buttons, host.element)}
      {shown && !host && (
        <div className="canvas-bulk-status">
          <div className="list-selection">
            <span>{t('general:selectedCount', { count, label: '' })}</span>
            <span>—</span>
            {group}
          </div>
        </div>
      )}
      {ACTIONS.map((action) => (
        <ConfirmationModal
          body={t(TEXT[action].body, { label: plural })}
          cancelLabel={t('general:cancel')}
          confirmingLabel={t(TEXT[action].confirming)}
          confirmLabel={t('general:confirm')}
          heading={t(TEXT[action].heading)}
          key={action}
          modalSlug={modalSlug(action)}
          onConfirm={() => run(action)}
        />
      ))}
    </>
  )
}
