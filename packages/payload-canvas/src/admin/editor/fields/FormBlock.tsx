'use client'

// Forms on pages, in the inspector:
// - `FormBlockActions` (`admin.custom.builderFormActions` on the Form block): for a saved form,
//   which shared form it is and where it is used, "Edit fields here" (a copy of its fields and
//   settings to edit on the page, written to the form when the page is published), "Edit form"
//   (the form builder) and "Move into this page" (its fields become this page's own); for a form
//   built here, where its answers go.
// - `FieldNameNote` (`admin.custom.builderFieldName` on a form field's `name`): renaming a field of
//   a form that has submissions warns that the old submissions keep the old name.

import { Button, useConfig } from '@payloadcms/ui'
import { useEffect, useState, type ReactNode } from 'react'

import { findBlock } from '../../../core/tree'
import type { Block, Operation } from '../../../core/types'
import { FORM_EDIT_PROP, FORM_SLOT, FORM_SUBMIT_BLOCK, formBlockMode, formEditOf, formIdOf, isSavedFormEdit } from '../../../forms/pageForms'
import type { SavedFormEditContent } from '../../../forms/savedEdit'
import { formSourceOf, movedFormLook } from '../../../forms/pageSync'
import { getBlockDefinition } from '../../../core/blocks'
import { builderViewPath } from '../../../plugin/links'
import { withNewIds } from '../actions'
import { propPathOf } from '../live/field'
import { useRuntime, type Runtime } from '../runtime'
import { useEditor } from '../store'
import { formBlockAround } from './FormFieldName'

export { FIELD_NAME_MARKER } from '../../../forms/blocks'

/** Path of the claim endpoint under the live path (plugin/formsSync.ts). */
const FORM_CLAIM_PATH = 'form-claim'

type ClaimResponse = { ok: true; kept: boolean; props: Record<string, unknown>; children: Block[] } | { ok: false; error: string }

/** A saved form as the editor shows it (the claim endpoint's `info` and `edit` intents, plugin/formsSync.ts). */
type SavedInfo = { title: string; usage: number | null; canEdit: boolean }
type SavedResponse = ({ ok: true; content?: SavedFormEditContent } & SavedInfo) | { ok: false; error: string }

/** Posts to the claim endpoint of the open document. Null when the request fails. */
async function claimEndpoint<T>(runtime: Runtime, body: Record<string, unknown>): Promise<T | null> {
  const { collection, id } = runtime.doc.meta.get()
  try {
    const response = await fetch(`${runtime.config.liveEndpoint}/${collection}/${encodeURIComponent(id)}/${FORM_CLAIM_PATH}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return (await response.json()) as T
  } catch {
    return null
  }
}

/** The saved form's title, where it is used, and whether the user may edit it. Null while it loads. */
function useSavedFormInfo(runtime: Runtime, blockId: string, formId: string | number | null): SavedInfo | null {
  const [info, setInfo] = useState<{ id: string | number; value: SavedInfo } | null>(null)
  useEffect(() => {
    if (formId === null || !blockId) return
    let cancelled = false
    void claimEndpoint<SavedResponse>(runtime, { block: blockId, form: formId, intent: 'info' }).then((body) => {
      if (!cancelled && body?.ok) setInfo({ id: formId, value: { title: body.title, usage: body.usage, canEdit: body.canEdit } })
    })
    return () => {
      cancelled = true
    }
  }, [runtime, blockId, formId])
  return info && formId !== null && info.id === formId ? info.value : null
}

/** "Used in 3 places", or null when unknown. */
const usageText = (usage: number | null) => (usage === null ? null : usage <= 1 ? 'Used in 1 place' : `Used in ${usage} places`)

/**
 * "Edit fields here": the saved form's fields and settings become this Form block's children and
 * props, with the edit (which form, and its hash). The block stays a saved form. One undo step.
 */
async function editHere(runtime: Runtime, blockId: string, formId: string | number): Promise<void> {
  const body = await claimEndpoint<SavedResponse>(runtime, { block: blockId, form: formId, intent: 'edit' })
  if (!body) {
    runtime.warn('The form could not be loaded. Check your connection and try again.')
    return
  }
  if (!body.ok || !body.content) {
    runtime.warn(body.ok ? 'The form could not be loaded.' : body.error)
    return
  }
  const form = findBlock(runtime.store.getState().layout, blockId)
  if (!form || formIdOf(form.props?.form) === null) return
  const { props, children, edit } = body.content
  const ops: Operation[] = [
    ...(form.slots?.[FORM_SLOT] ?? []).map((child): Operation => ({ type: 'remove', id: child.id })),
    { type: 'update', id: blockId, props: { ...props, [FORM_EDIT_PROP]: edit } },
    ...children.map(withNewSubmitId).map((block, i): Operation => ({ type: 'insert', block, to: { parentId: blockId, slot: FORM_SLOT, index: i } })),
  ]
  if (!runtime.store.apply(ops, { select: children[0]?.id ?? blockId })) return
  runtime.notify(`You can edit “${body.title}” here. Publish the page to save it to the form.`)
}

/** The Submit button gets a new id: two blocks may edit the same form. Field ids stay (they are the form's row ids). */
const withNewSubmitId = (block: Block): Block => (block.type === FORM_SUBMIT_BLOCK ? withNewIds(block) : block)

/** "Discard changes": the Form block shows the saved form as it is stored again. One undo step. */
function discardEdit(runtime: Runtime, blockId: string): void {
  const form = findBlock(runtime.store.getState().layout, blockId)
  if (!form) return
  const settings = Object.keys(form.props ?? {}).filter((key) => key !== 'mode' && key !== 'form')
  const ops: Operation[] = [
    ...(form.slots?.[FORM_SLOT] ?? []).map((child): Operation => ({ type: 'remove', id: child.id })),
    ...(settings.length > 0 ? [{ type: 'update', id: blockId, props: {}, unsetProps: settings } as Operation] : []),
  ]
  if (ops.length > 0) runtime.store.apply(ops, { select: blockId })
}

/** The number of submissions of a form, or null while it loads or when it cannot be read. */
function useSubmissionCount(runtime: Runtime, formId: string | number | null): number | null {
  const submissions = runtime.config.forms?.submissions ?? null
  const [count, setCount] = useState<{ id: string | number; total: number } | null>(null)
  useEffect(() => {
    if (formId === null || !submissions) return
    const controller = new AbortController()
    const url = `${runtime.api}/${submissions}?where[form][equals]=${encodeURIComponent(String(formId))}&limit=1&depth=0`
    fetch(url, { credentials: 'include', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { totalDocs?: unknown } | null) => {
        if (typeof body?.totalDocs === 'number') setCount({ id: formId, total: body.totalDocs })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [formId, submissions, runtime.api])
  return count && formId !== null && count.id === formId ? count.total : null
}

/** "Move into this page": the saved form's fields and settings become this Form block's own. One undo step. */
async function moveIntoPage(runtime: Runtime, blockId: string, formId: string | number): Promise<void> {
  const body = await claimEndpoint<ClaimResponse>(runtime, { block: blockId, form: formId })
  if (!body) {
    runtime.warn('The form could not be moved. Check your connection and try again.')
    return
  }
  if (!body.ok) {
    runtime.warn(body.error)
    return
  }
  const { layout } = runtime.store.getState()
  const form = findBlock(layout, blockId)
  if (!form) return
  // The saved form's fields replace what the block holds (a block switched from "Build here" may
  // still hold fields): no second set of names and Submit buttons. New ids: two blocks may move the same form in.
  const children = body.children.map(withNewIds)
  const unset = body.kept ? [] : ['form']
  // A block that was only a box around the saved form gets the Form block's layout and part classes.
  const look = movedFormLook(form, getBlockDefinition(runtime.config.blocks, form.type))
  const ops: Operation[] = [
    ...(form.slots?.[FORM_SLOT] ?? []).map((child): Operation => ({ type: 'remove', id: child.id })),
    { type: 'update', id: blockId, props: body.props, ...(unset.length > 0 ? { unsetProps: unset } : {}), ...look },
    ...children.map((block, i): Operation => ({ type: 'insert', block, to: { parentId: blockId, slot: FORM_SLOT, index: i } })),
  ]
  if (!runtime.store.apply(ops, { select: blockId })) return
  runtime.notify(
    body.kept
      ? 'The form is now part of this page. Publish the page to save changes to it; its submissions stay.'
      : 'Copied the form into this page. Other pages use the saved form, so this page gets its own form when you publish.',
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="builder-field-note">{children}</p>
}

/** The Form block's actions, under its mode. */
export function FormBlockActions({ path }: { path: string }) {
  const runtime = useRuntime()
  const { config } = useConfig()
  const blockId = propPathOf(path)?.blockId ?? ''
  const block = useEditor(runtime.store, (s) => findBlock(s.view, blockId))
  const mode = formBlockMode(block?.props, block?.slots)
  const formId = formIdOf(block?.props?.form)
  const count = useSubmissionCount(runtime, formId)
  const info = useSavedFormInfo(runtime, mode === 'saved' ? blockId : '', formId)
  const editing = mode === 'saved' && formEditOf(block?.props) !== null
  const [busy, setBusy] = useState(false)
  const forms = runtime.config.forms
  if (!block || !forms) return null
  const admin = config.routes.admin === '/' ? '' : config.routes.admin
  const answers =
    count === null ? null : count === 0 ? 'No submissions yet.' : `${count} ${count === 1 ? 'submission' : 'submissions'} so far.`
  const submissionsLink =
    formId !== null && forms.submissions ? `${admin}/collections/${forms.submissions}?where[form][equals]=${encodeURIComponent(String(formId))}` : null

  if (mode === 'build') {
    return (
      <div className="builder-form-actions">
        <Note>
          {formId === null
            ? 'Visitors can send this form once the page is published. Publishing saves it to Forms.'
            : `Publishing the page saves changes to this form (Forms #${String(formId)}). ${answers ?? ''}`}
        </Note>
        {submissionsLink && count ? (
          <Button el="link" url={submissionsLink} newTab buttonStyle="secondary" size="small" margin={false}>
            View submissions
          </Button>
        ) : null}
      </div>
    )
  }
  if (formId === null) return null
  const usage = info ? usageText(info.usage) : null
  return (
    <div className="builder-form-actions">
      <SharedFormMark title={info?.title ?? null} usage={usage} />
      {editing ? (
        <Note>Publishing this page saves your changes to this form, on every page that shows it. Until then, they show the form as it is now.</Note>
      ) : info && !info.canEdit ? (
        <Note>You may not change this form. Its fields show here as they are.</Note>
      ) : (
        <Note>Its fields belong to the form, not to this page. Edit them here or in the form builder.</Note>
      )}
      {answers ? <Note>{answers}</Note> : null}
      <div className="builder-form-actions__row">
        {editing ? (
          <Button buttonStyle="secondary" size="small" margin={false} tooltip="Show the form as it is saved, without your changes" onClick={() => discardEdit(runtime, blockId)}>
            Discard changes
          </Button>
        ) : info?.canEdit ? (
          <Button
            buttonStyle="primary"
            size="small"
            margin={false}
            disabled={busy}
            tooltip="Edit its fields and settings on this page. Publishing saves them to the form."
            onClick={() => {
              setBusy(true)
              void editHere(runtime, blockId, formId).finally(() => setBusy(false))
            }}
          >
            Edit fields here
          </Button>
        ) : null}
        <Button el="link" url={builderViewPath(config.routes.admin, forms.collection, formId)} newTab buttonStyle="secondary" size="small" margin={false}>
          Edit form
        </Button>
        {editing ? null : (
          <Button
            buttonStyle="secondary"
            size="small"
            margin={false}
            disabled={busy}
            tooltip="Its fields become blocks in this form, so you edit them here"
            onClick={() => {
              setBusy(true)
              void moveIntoPage(runtime, blockId, formId).finally(() => setBusy(false))
            }}
          >
            Move into this page
          </Button>
        )}
      </div>
    </div>
  )
}

/** Which shared form a saved Form block shows: its name, and where it is used. */
function SharedFormMark({ title, usage }: { title: string | null; usage: string | null }) {
  return (
    <div className="builder-shared-form">
      <span className="builder-shared-form__label">Shared form</span>
      <span className="builder-shared-form__title">{title ?? 'Loading…'}</span>
      {usage ? <span className="builder-shared-form__usage">{usage}</span> : null}
    </div>
  )
}

/**
 * Under a form field's name: renaming a field of a form with submissions keeps the old
 * submissions under the old name. Compares with the name the field had when it was selected.
 */
export function FieldNameNote({ path, value, children }: { path: string; value: unknown; children: ReactNode }) {
  const runtime = useRuntime()
  const blockId = propPathOf(path)?.blockId ?? ''
  // The name when the field was selected (the inspector remounts per block).
  const [first] = useState(value)
  const form = useEditor(runtime.store, (s) => formBlockAround(s.view, blockId))
  const forms = runtime.config.forms
  // On a page: the Form block's form. In the form builder: the open form itself.
  const meta = runtime.doc.meta.get()
  const formId = form ? formIdOf(form.props?.form) : forms && meta.collection === forms.collection ? meta.id : null
  const count = useSubmissionCount(runtime, formId)
  const renamed = typeof first === 'string' && first !== '' && value !== first
  return (
    <>
      {children}
      {form && isSavedFormEdit(form) ? (
        <p className="builder-field-note">This field belongs to a shared form. Publishing this page saves it to the form, on every page that shows it.</p>
      ) : null}
      {renamed && count ? (
        <p className="builder-field-note builder-field-note--warning">
          This form has {count} {count === 1 ? 'submission' : 'submissions'}. They keep the old name “{String(first)}”; new ones use the new name.
        </p>
      ) : null}
    </>
  )
}

type SourceInfo = { collection: string; document: string; title: string | null }

/**
 * In the form builder: a form built on a page says so, with a link to that page, because the
 * page's next publish of a change to the form writes its own version over changes made here.
 */
export function FormSourceNote() {
  const runtime = useRuntime()
  const { config } = useConfig()
  const forms = runtime.config.forms
  const meta = runtime.doc.meta.get()
  const isForm = Boolean(forms && meta.collection === forms.collection)
  const [source, setSource] = useState<SourceInfo | null>(null)
  useEffect(() => {
    if (!isForm || !forms) return
    const controller = new AbortController()
    const load = async () => {
      const response = await fetch(`${runtime.api}/${forms.collection}/${encodeURIComponent(meta.id)}?depth=0`, { credentials: 'include', signal: controller.signal })
      const doc = response.ok ? ((await response.json()) as Record<string, unknown>) : null
      const own = doc ? formSourceOf(doc) : null
      if (!own) return
      const page = await fetch(`${runtime.api}/${own.collection}/${encodeURIComponent(own.document)}?depth=0&draft=true`, { credentials: 'include', signal: controller.signal })
      const pageDoc = page.ok ? ((await page.json()) as Record<string, unknown>) : null
      const title = typeof pageDoc?.title === 'string' && pageDoc.title ? pageDoc.title : null
      setSource({ collection: own.collection, document: own.document, title })
    }
    load().catch(() => {})
    return () => controller.abort()
  }, [isForm, forms, meta.id, runtime.api])
  if (!source) return null
  return (
    <div className="builder-form-actions builder-form-actions--source">
      <p className="builder-field-note builder-field-note--warning">
        This form is built on the page {source.title ? `“${source.title}”` : `#${source.document}`}. Edit it there: when that page publishes a change to this form, it replaces changes made here.
      </p>
      <Button el="link" url={builderViewPath(config.routes.admin, source.collection, source.document)} buttonStyle="secondary" size="small" margin={false}>
        Open the page
      </Button>
    </div>
  )
}
