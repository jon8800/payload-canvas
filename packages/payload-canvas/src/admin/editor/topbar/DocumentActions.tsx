'use client'

// The save state (in the top bar's status group, DocumentTitle.tsx) and the right side of the top
// bar: the Preview and settings icon buttons, and Publish.

import { ConfirmationModal, useConfig, useDocumentDrawer, useModal, useRouteTransition } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import type { DefaultDocumentIDType } from 'payload'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

import { findBlock } from '../../../core'
import { editViewPath } from '../../../plugin/links'
import { BlockIcon, Icon } from '../icons'
import { LayoutIcon } from '../layout/icons'
import { MenuButton, type MenuEntry } from '../menu/Menu'
import { blockSummary } from '../names'
import { useEditor } from '../store'
import { useRuntime } from '../runtime'
import { publishShortcut } from '../shortcuts'
import { Popover, usePopover } from '../styles/popover'
import { useCollectionLabel } from '../templates/useTemplate'
import { useModalA11y } from '../ui/modalA11y'
import { useValue, useValueSelector } from '../valueStore'
import { checksState, publishPage } from '../checks/state'
import { publishState } from './document'
import type { PublishProblem } from './problems'
import { formatSaveTime } from './saveTime'
import { RouterIntercept } from './screens/DrawerRouter'
import { DrawerWidth } from './screens/DrawerWidth'
import { SettingsDrawerIdAtEnd, SettingsDrawerOneColumn, SettingsDrawerReload, SettingsDrawerSlug } from './settingsDrawer'
import { useDrawerLabels } from './drawerLabels'
import { focusDrawerField } from './settingsFocus'

type SaveStateName = 'connecting' | 'offline' | 'reconnecting' | 'failed' | 'saving' | 'saved'

/**
 * "Saving…" while this editor has unconfirmed changes or the session has unsaved commits, then
 * "Saved 12:04" (with the day when it is not today). Errors win: "Offline" while commits cannot
 * reach the server, "Not saved" (with the reason in the tooltip and "Retry now") while the server
 * cannot save the draft. The text has a minimum width, so the bar does not shift between the
 * normal states. It sits in the status group after the published state (DocumentStatus).
 */
export function SaveState() {
  const runtime = useRuntime()
  const live = useValue(runtime.live)
  const { updatedAt, drafts } = useValue(runtime.doc.meta)
  const [retrying, setRetrying] = useState(false)
  // Without drafts (saved sections, collections without versions) each save is the document itself.
  const asWhat = drafts ? ' as a draft' : ''

  let state: SaveStateName = 'saved'
  if (!live || live.status === 'connecting') state = 'connecting'
  else if (live.offline) state = 'offline'
  else if (live.status === 'reconnecting') state = 'reconnecting'
  else if (live.saveError) state = 'failed'
  else if (live.pending || live.unsaved) state = 'saving'
  const savedAt = live?.savedAt ?? updatedAt
  // The bar shows only the day of an earlier save; the tooltip has the time too.
  const time = formatSaveTime(savedAt, { short: true })
  const fullTime = formatSaveTime(savedAt)
  const saveError = live?.saveError ?? null
  const text = {
    connecting: 'Connecting…',
    offline: 'Offline · changes kept',
    reconnecting: 'Reconnecting…',
    failed: saveError?.retrying ? 'Not saved, retrying…' : 'Not saved',
    saving: 'Saving…',
    saved: time ? `Saved ${time}` : 'Saved',
  }[state]
  const tooltip = {
    connecting: 'Connecting to the live session',
    offline: 'Offline. Your changes are kept in this tab and sent when the connection is back. Do not close the tab.',
    reconnecting: 'The live connection dropped. Reconnecting.',
    failed: `The server could not save ${drafts ? 'the draft' : 'your changes'}: ${saveError?.message ?? 'unknown error'}
${
      saveError?.retrying ? 'It tries again automatically. ' : ''
    }Your changes are kept on the server.`,
    saving: `Your changes are being saved${asWhat}`,
    saved: `All changes are saved${asWhat}${fullTime && fullTime !== time ? ` · ${fullTime}` : ''}`,
  }[state]

  const retry = async () => {
    setRetrying(true)
    await runtime.doc.retrySave()
    setRetrying(false)
  }

  return (
    <div className="builder-bar__save-wrap">
      <output className="builder-bar__save" data-state={state} data-tooltip={tooltip} aria-live="polite">
        {(state === 'offline' || state === 'failed') && <Icon name="warning" size={13} />}
        <span className="builder-bar__save-text">{text}</span>
      </output>
      {state === 'failed' && (
        <button type="button" className="builder-bar__save-retry" disabled={retrying} onClick={() => void retry()}>
          {retrying ? 'Retrying…' : 'Retry now'}
        </button>
      )}
    </div>
  )
}

/** Opens the draft preview (the collection's live preview URL), else the public page, in a new tab. */
export function PreviewButton() {
  const runtime = useRuntime()
  const { previewUrl, url } = useValue(runtime.doc.meta)
  const href = previewUrl ?? url
  if (!href) return null
  const label = previewUrl ? 'Preview the draft in a new tab' : 'Open the page in a new tab'
  return (
    <a className="builder-editor__icon-button" href={href} target="_blank" rel="noopener noreferrer" aria-label={label} data-tooltip={label}>
      <Icon name="external" />
    </a>
  )
}

/**
 * Opens the document's own edit form (title, slug, SEO, …) in Payload's document drawer. After
 * a save the top bar loads the document again. The drawer has no Publish button (the top bar has
 * one) and no "…" menu (duplicate, delete): it saves by autosave or Payload's "Save draft".
 */
export function PageSettings() {
  const runtime = useRuntime()
  const { collection, id } = useValue(runtime.doc.meta)
  const request = useValue(runtime.doc.settingsRequest)
  const singular = useCollectionLabel(collection, 'singular')
  const {
    config: { routes },
    getEntityConfig,
  } = useConfig()
  const lockDocuments = getEntityConfig({ collectionSlug: collection })?.lockDocuments
  const lockDuration = typeof lockDocuments === 'object' ? lockDocuments.duration : undefined
  const renewLockMs = Math.min(60_000, (lockDuration && Number.isFinite(lockDuration) && lockDuration > 0 ? lockDuration : 300) * 500)
  // Numeric ids go to Payload as numbers (the app's ID type can be `number`).
  const docId = (/^\d+$/.test(id) ? Number(id) : id) as DefaultDocumentIDType
  const [DocumentDrawer, , { drawerSlug, openDrawer, closeDrawer, isDrawerOpen }] = useDocumentDrawer({ collectionSlug: collection, id: docId })
  // Payload's labels in a drawer point at ids its inputs do not have: point them at the inputs.
  useDrawerLabels(drawerSlug, isDrawerOpen)
  // A new key mounts the drawer's form again: Payload loads the document again.
  const [formKey, setFormKey] = useState(0)

  // The drawer takes Payload's document lock first, so a second person gets Payload's "Document
  // locked" dialog when the form loads (see live/fieldsGuard.ts).
  const open = useEffectEvent(async () => {
    await runtime.doc.settingsLock(true)
    const focus = runtime.doc.settingsFocus.get()
    if (focus && isDrawerOpen) {
      focusDrawerField(drawerSlug, focus)
      return
    }
    openDrawer()
    if (focus) focusDrawerField(drawerSlug, focus)
  })
  const reload = useCallback(async () => {
    await runtime.doc.settingsLock(true)
    setFormKey((key) => key + 1)
  }, [runtime])

  useEffect(() => {
    if (request > 0) void open()
  }, [request])

  // Closing the drawer gives the lock back and reloads the header (title, slug, a template's
  // collection, …).
  useEffect(() => {
    const { settingsOpen } = runtime.doc
    if (settingsOpen.get() === isDrawerOpen) return
    settingsOpen.set(isDrawerOpen)
    if (isDrawerOpen) return
    void runtime.doc.settingsLock(false)
    void runtime.doc.refresh()
    // The drawer's saves may have changed a region's fields: the canvas shows them again.
    runtime.regions?.reload()
  }, [isDrawerOpen, runtime])
  // Leaving the builder (or closing the tab) with the drawer open gives the lock back too.
  useEffect(() => {
    if (!isDrawerOpen) return
    const release = () => void runtime.doc.settingsLock(false)
    // A crashed tab expires on the server; an open drawer renews before that expiry.
    const timer = window.setInterval(() => void runtime.doc.settingsLock(true), renewLockMs)
    window.addEventListener('pagehide', release)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', release)
    }
  }, [isDrawerOpen, runtime, renewLockMs])
  useEffect(
    () => () => {
      if (!runtime.doc.settingsOpen.get()) return
      runtime.doc.settingsOpen.set(false)
      void runtime.doc.settingsLock(false)
    },
    [runtime],
  )

  // Payload's "Document locked" dialog: "Go back" pushes the collection list and the dashboard
  // button pushes the admin home. In the builder they close the drawer instead.
  const admin = routes.admin === '/' ? '' : routes.admin
  const intercept = useCallback(
    (href: string) => {
      const path = new URL(href, window.location.origin).pathname.replace(/\/$/, '')
      if (path !== admin && path !== `${admin}/collections/${collection}`) return false
      closeDrawer()
      return true
    },
    [admin, collection, closeDrawer],
  )

  return (
    <>
      <button
        type="button"
        className="builder-editor__icon-button"
        aria-label={`${singular} settings`}
        data-tooltip={`Title and other ${singular.toLowerCase()} settings`}
        onClick={() => runtime.doc.openSettings()}
      >
        <Icon name="settings" />
      </button>
      {/* The settings drawer holds a few document fields, not a whole page: narrow, on the right. */}
      <DrawerWidth slug={drawerSlug} width="min(720px, calc(100% - var(--gutter-h)))" />
      <SettingsDrawerIdAtEnd slug={drawerSlug} />
      <SettingsDrawerOneColumn slug={drawerSlug} />
      <SettingsDrawerSlug value={drawerSlug}>
        <SettingsDrawerReload value={reload}>
          <RouterIntercept intercept={intercept}>
            <DocumentDrawer
              key={formKey}
              disableActions
              onSave={() => {
                void runtime.doc.refresh()
                runtime.regions?.reload()
              }}
            />
          </RouterIntercept>
        </SettingsDrawerReload>
      </SettingsDrawerSlug>
    </>
  )
}

/**
 * "Publish" or "Publish changes" (disabled when nothing changed since the last publish) with a menu: Unpublish,
 * Revert to published, the versions and the API screen (in a drawer), and links to all fields
 * and the live page. Collections without drafts get the menu only.
 */
export function PublishButton() {
  const runtime = useRuntime()
  const meta = useValue(runtime.doc.meta)
  const busy = useValue(runtime.doc.busy)
  const live = useValue(runtime.live)
  const { openModal } = useModal()
  const router = useRouter()
  const { startRouteTransition } = useRouteTransition()
  const {
    config: { routes },
  } = useConfig()
  // Payload's form with every field. `form`: it stays open also with `editor.openInBuilder`.
  const docPath = editViewPath(routes.admin, meta.collection, meta.id, { form: true })
  const revertSlug = `builder-revert-${meta.collection}-${meta.id}`
  const unpublishSlug = `builder-unpublish-${meta.collection}-${meta.id}`
  useModalA11y(revertSlug, { alert: true })
  useModalA11y(unpublishSlug, { alert: true })

  const published = meta.publishedAt !== null
  const { changed, canPublish } = publishState(meta, busy, live)
  const shortcut = publishShortcut()
  // Publish checks the page first (checks/state.ts).
  const checking = useValueSelector(checksState(runtime), (s) => s.publishing && !s.open)

  // Safe actions first; the ones that change what the site shows last, after a separator.
  // Versions and API open Payload's screens in a drawer, so the builder stays open.
  const items = (): MenuEntry[] => [
    ...(meta.url && (published || !meta.drafts) ? [{ icon: 'external' as const, label: 'View the live page', href: meta.url, newTab: true }] : []),
    { icon: 'compose', label: 'All fields', run: () => startRouteTransition(() => router.push(docPath)) },
    ...(meta.versions !== null
      ? [{ icon: 'layers' as const, label: meta.versions > 0 ? `Versions (${meta.versions})` : 'Versions', ownFocus: true, run: () => runtime.doc.openScreen('versions') }]
      : []),
    { icon: 'hash', label: 'API', ownFocus: true, run: () => runtime.doc.openScreen('api') },
    ...(meta.drafts
      ? [
          'separator' as const,
          {
            icon: 'undo' as const,
            label: 'Revert to published',
            disabled: meta.status !== 'changed' || busy !== null,
            danger: true,
            ownFocus: true,
            run: () => openModal(revertSlug),
          },
          // Not the eye-off icon: in Layers that means "hide on the site".
          {
            icon: <LayoutIcon name="globeOff" size={14} />,
            label: 'Unpublish',
            disabled: !published || busy !== null,
            danger: true,
            ownFocus: true,
            run: () => openModal(unpublishSlug),
          },
        ]
      : []),
  ]

  // A document that was never published has no "changes" to publish.
  const publishLabel = published ? 'Publish changes' : 'Publish'
  const busyLabel = { publish: 'Publishing…', unpublish: 'Unpublishing…', revert: 'Reverting…', restore: 'Restoring…', rename: publishLabel }

  return (
    <div className="builder-bar__publish" data-quiet={meta.drafts && !changed ? '' : undefined}>
      <PublishProblems />
      {meta.drafts && (
        <button
          type="button"
          className="builder-bar__publish-main"
          disabled={!canPublish || checking}
          data-tooltip={changed ? `Publish the draft to the site · ${shortcut.text}` : 'Nothing changed since the last publish'}
          aria-keyshortcuts={shortcut.aria}
          onClick={() => void publishPage(runtime)}
        >
          {checking ? 'Checking…' : busy ? busyLabel[busy] : publishLabel}
        </button>
      )}
      <MenuButton
        className={meta.drafts ? 'builder-bar__publish-more' : 'builder-editor__icon-button'}
        triggerLabel="More document actions"
        tooltip="More document actions"
        label="Document actions"
        items={items}
      >
        <Icon name={meta.drafts ? 'chevronDown' : 'more'} size={meta.drafts ? 14 : 16} />
      </MenuButton>
      <ConfirmationModal
        modalSlug={revertSlug}
        heading="Revert to published?"
        body="This drops every draft change since the last publish, for everyone editing this document. The canvas reloads with the published version."
        confirmLabel="Revert"
        confirmingLabel="Reverting…"
        onConfirm={async () => {
          await runtime.doc.run('revert')
        }}
      />
      <ConfirmationModal
        modalSlug={unpublishSlug}
        heading="Unpublish?"
        body="The site stops showing this document. The draft and its changes stay."
        confirmLabel="Unpublish"
        confirmingLabel="Unpublishing…"
        onConfirm={async () => {
          await runtime.doc.run('unpublish')
        }}
      />
    </div>
  )
}

/**
 * What stopped the last publish: a button with the count next to Publish, and a list under it.
 * The list opens by itself after a failed publish. A click on a block problem selects the block;
 * a document problem (title, slug) opens the settings drawer.
 */
function PublishProblems() {
  const runtime = useRuntime()
  const problems = useValue(runtime.problems)
  const request = useValue(runtime.problemsRequest)
  const layout = useEditor(runtime.store, (s) => s.layout)
  const { collection } = useValue(runtime.doc.meta)
  const singular = useCollectionLabel(collection, 'singular')
  const list = usePopover('auto')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const show = useEffectEvent(() => {
    if (buttonRef.current) list.show(buttonRef.current)
  })

  useEffect(() => {
    if (request > 0) show()
  }, [request])

  if (problems.length === 0) return null
  const count = problems.length
  const go = (problem: PublishProblem) => {
    list.hide()
    if (problem.blockId) {
      runtime.inspectorTab.set('block')
      runtime.store.select(problem.blockId)
      return
    }
    // A field of a page region: select the region on the canvas and open the drawer at the field.
    const found = problem.path ? runtime.regions?.fieldOf(problem.path) : null
    if (found && runtime.regions) {
      runtime.inspectorTab.set('block')
      runtime.regions.selected.set(found.region.name)
      runtime.doc.openSettings({ path: found.field.path, tabs: found.field.tabs })
      return
    }
    runtime.doc.openSettings()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="builder-bar__problems"
        aria-haspopup="dialog"
        aria-expanded={list.open}
        aria-label={`${count} ${count === 1 ? 'problem stops' : 'problems stop'} publishing. Show the list.`}
        data-tooltip="Fix these to publish"
        onClick={(e) => list.toggle(e.currentTarget)}
      >
        <Icon name="warning" size={14} />
        {count}
      </button>
      <Popover {...list.props} className="builder-bar__problems-popover" label="Fix these to publish">
        <p className="builder-bar__problems-title">Fix these to publish</p>
        <ul className="builder-bar__problems-list">
          {problems.map((problem, index) => {
            const block = problem.blockId ? findBlock(layout, problem.blockId) : null
            const region = !block && problem.path ? runtime.regions?.fieldOf(problem.path)?.region : null
            const where = block ? blockSummary(block, runtime.blockLabel(block.type)) : region ? region.label : `${singular} settings`
            return (
              // oxlint-disable-next-line react/no-array-index-key -- problems have no id; the list is replaced as a whole
              <li key={index}>
                <button type="button" className="builder-bar__problem" onClick={() => go(problem)}>
                  <span className="builder-bar__problem-icon">
                    {block ? <BlockIcon name={runtime.blockIcon(block.type)} size={14} /> : <Icon name="settings" size={14} />}
                  </span>
                  <span className="builder-bar__problem-text">
                    <span className="builder-bar__problem-where">{where}</span>
                    <span className="builder-bar__problem-message">{problem.message}</span>
                  </span>
                  <span className="builder-bar__problem-action">{block ? 'Show' : 'Open'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </Popover>
    </>
  )
}
