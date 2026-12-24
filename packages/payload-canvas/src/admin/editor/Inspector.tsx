'use client'

import { CheckboxInput, TextareaInput, TextInput } from '@payloadcms/ui'
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState, type ChangeEvent } from 'react'

import { blockParts, dataText, findBlock, getBlockDefinition, htmlIdProblem, htmlIdsOf, parseDataText, parseStyleText, styleNameProblem, styleText } from '../../core'
import { AttrBindSlot, useBindingScope } from './templates/Bindable'
import type { Block, Operation } from '../../core/types'
import { BLOCK_TABS, blockTabs, parseTabPicks, preferredTab, tabFor, type BlockTab, type TabPicks } from './inspectorTab'
import { styleTarget } from './styles/styleTarget'
import { classesOnCanvas } from './styles/canvasClasses'
import { BlockIcon, Icon } from './icons'
import { Tabs } from './ui/Tabs'
import { useContentMode } from './contentMode'
import { blockMenuEntries } from './menu/blockMenu'
import { MenuButton } from './menu/Menu'
import { renameRequest } from './menu/requests'
import { blockName, typeName } from './names'
import { RenameInput } from './Outline'
import { EditingBanner } from './live/PresenceUI'
import { LocaleNote } from './locale/LocaleField'
import { useAccessRefresh } from './fields/access'
import { InputError } from './fields/CheckedInputs'
import { BlockContentFields } from './renderField'
import { useRuntime, type InspectorTab, type Runtime } from './runtime'
import { storesBuilderData, storesClasses } from './actions'
import { isMulti } from './selection'
import { SelectionPane } from './SelectionPane'
import type { ShortcutId } from './shortcuts'
import { ShortcutTips } from './ShortcutList'
import { useEditor } from './store'
import { StylesPanel } from './styles/StylesPanel'
import { writeClassName } from './styles/context'
import { breakpointWidths, useStyleTokens, withFallback } from './styles/tokens'
import { FieldSection } from './fields/GroupField'
import { displayValue, hiddenRanges, SCREEN_RANGES, setHiddenOn, type ScreenRange } from './screenHide'
import './advanced.css'
import { Select } from './ui/Select'
import { usePayloadControlNames } from './ui/payloadA11y'
import { useOptionalValue, useValue, useValueSelector } from './valueStore'
import { RegionPane } from './regions/RegionPane'
import { FramePartPane } from './parts/FramePartPane'
import { SECTION_REF_BLOCK } from '../../blocks/builtins/sectionRef'
import { ComponentBanner, ComponentValuesPanel } from './sections/ComponentFields'
import { AB_TEST_BLOCK } from '../../abtests/shared'
import { AbTestBanner, AbTestPanel, AbTestSettings, isAbBlock } from './abtest/AbTestPanel'

// Panels most sessions never open load when they do. A pause of a few milliseconds, once.
const AssistantPanel = lazy(() => import('./assistant/AssistantPanel').then((m) => ({ default: m.AssistantPanel })))
const MotionPanel = lazy(() => import('./motion/MotionPanel').then((m) => ({ default: m.MotionPanel })))

export function Inspector() {
  const runtime = useRuntime()
  const { inspectorRef } = runtime
  const tab = useValue(runtime.inspectorTab)
  // Once opened, the assistant stays mounted, so its scroll position and draft stay too.
  const [assistantOpened, setAssistantOpened] = useState(false)
  if (tab === 'assistant' && !assistantOpened) setAssistantOpened(true)
  const setTab = (next: InspectorTab) => (next === 'assistant' ? runtime.toggleAssistant(true) : runtime.inspectorTab.set(next))
  // Field access: ask the server again after edits to blocks with access rules.
  useAccessRefresh()
  // Payload's icon-only buttons and selects get accessible names.
  usePayloadControlNames(inspectorRef)
  // The document's own fields open in Payload's drawer from the top bar ("Page settings").
  return (
    <div ref={inspectorRef} className="builder-editor__inspector">
      {runtime.assistant && (
        <div className="builder-editor__inspector-head">
          <Tabs
            value={tab}
            onChange={setTab}
            variant="segmented"
            options={[
              { id: 'block', label: 'Block' },
              { id: 'assistant', label: 'Assistant', icon: 'sparkle' },
            ]}
          />
        </div>
      )}
      <div className="builder-editor__inspector-body" hidden={tab !== 'block'}>
        <ComponentBanner />
        <BlockPane />
      </div>
      {runtime.assistant && assistantOpened && (
        <Suspense fallback={null}>
          <AssistantPanel hidden={tab !== 'assistant'} />
        </Suspense>
      )}
    </div>
  )
}

/** The tips the empty state shows, in this order. */
const TIP_IDS: readonly ShortcutId[] = ['publish', 'assistant', 'copy', 'paste', 'undo']

/** The tips content mode keeps: the others add, copy or paste blocks. */
const CONTENT_TIP_IDS: readonly ShortcutId[] = ['publish', 'assistant', 'undo']

function EmptyState() {
  const runtime = useRuntime()
  const drafts = useValueSelector(runtime.doc.meta, (meta) => meta.drafts)
  const contentMode = useContentMode(runtime)
  return (
    <div className="builder-editor__empty builder-editor__empty--inspector">
      <Icon name="cursor" size={20} />
      <p>No block selected</p>
      <p className="builder-editor__hint">
        {contentMode
          ? 'Click a text, image or link on the canvas or in Layers to edit it.'
          : 'Click a block on the canvas or in Layers to edit its content and styles. Drag blocks from the Blocks tab to build the page.'}
      </p>
      <ShortcutTips ids={contentMode ? CONTENT_TIP_IDS : TIP_IDS} ai={Boolean(runtime.assistant)} publish={drafts} />
    </div>
  )
}

const TAB_STORAGE_KEY = 'payload-builder:inspector-tab'
const TAB_PICKS_STORAGE_KEY = 'payload-builder:inspector-tab-by-type'

/** The tab the user last chose, kept in this browser. Null before the first choice. */
function readTabChoice(): BlockTab | null {
  try {
    const value = localStorage.getItem(TAB_STORAGE_KEY)
    return BLOCK_TABS.includes(value as BlockTab) ? (value as BlockTab) : null
  } catch {
    return null
  }
}

/** The tabs the user chose per block type, kept in this browser. */
function readTabPicks(): TabPicks {
  try {
    return parseTabPicks(localStorage.getItem(TAB_PICKS_STORAGE_KEY))
  } catch {
    return {}
  }
}

function saveTabChoice(tab: BlockTab, picks: TabPicks) {
  try {
    localStorage.setItem(TAB_STORAGE_KEY, tab)
    localStorage.setItem(TAB_PICKS_STORAGE_KEY, JSON.stringify(picks))
  } catch {
    // Storage blocked: the choice lasts until the editor closes.
  }
}

function BlockPane() {
  const runtime = useRuntime()
  // Another block selected: the selection on the canvas and in the outline paints first, the
  // inspector (Payload's inputs, the slowest part to mount) follows in a deferred render.
  // Edits to the shown block stay synchronous, so a controlled input never lags behind typing.
  const selectedId = useEditor(runtime.store, (s) => s.selectedId)
  const shownId = useDeferredValue(selectedId)
  const several = useDeferredValue(useEditor(runtime.store, isMulti))
  // The block in the editor's locale: the inspector shows and edits that locale's values.
  const block = useEditor(runtime.store, (s) => (shownId ? findBlock(s.view, shownId) : null))
  // The user's tab stays chosen across visits: per block type, and the last pick for the rest
  // (like Webflow's Style panel). A block type's `defaultTab` comes before the last pick.
  const [chosen, setChosen] = useState<BlockTab | null>(() => (typeof window === 'undefined' ? null : readTabChoice()))
  const [picks, setPicks] = useState<TabPicks>(() => (typeof window === 'undefined' ? {} : readTabPicks()))
  const focusRequest = useValue(runtime.focusRequest)
  // A selected page region shows its own pane.
  const region = useOptionalValue(runtime.regions?.selected ?? null)
  // So does a selected frame part (the site's header or footer).
  const part = useValue(runtime.frameParts.selected)
  // A block that was just added keeps its content open while it stays selected, also after the
  // focus request clears.
  const [addedId, setAddedId] = useState<string | null>(null)
  if (block && focusRequest === block.id && addedId !== block.id) setAddedId(block.id)
  const def = block ? getBlockDefinition(runtime.config.blocks, block.type) : undefined
  // Content mode edits content only: no Styles, Motion or Advanced tab.
  const contentMode = useContentMode(runtime)
  // A Payload blocks field keeps only the classes of blocks with class keys: Content and Styles.
  const styled = block !== null && storesClasses(runtime, block.type)
  // Only the tabs that change something for this block.
  const tabs: BlockTab[] = styled ? blockTabs(def, storesBuilderData(runtime)) : ['content']
  const tab = block && !contentMode ? tabFor(preferredTab(def, block.type, picks, chosen), def, block.id === addedId, tabs) : 'content'
  const setTab = (next: BlockTab) => {
    setAddedId(null)
    setChosen(next)
    const nextPicks = block ? { ...picks, [block.type]: next } : picks
    setPicks(nextPicks)
    saveTabChoice(next, nextPicks)
  }

  // A block that was just added: focus its first content field.
  useEffect(() => {
    if (!block || focusRequest !== block.id) return
    // The request clears inside the frame: clearing it here re-renders the inspector, and the
    // cleanup would cancel the frame before the field gets focus.
    const frame = requestAnimationFrame(() => {
      runtime.focusRequest.set(null)
      const field = runtime.inspectorRef.current?.querySelector<HTMLElement>(
        '.builder-editor__fields input:not([type="hidden"]):not([type="checkbox"]), .builder-editor__fields textarea, .builder-editor__fields [contenteditable="true"]',
      )
      field?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [block, focusRequest, runtime])

  if (!block) {
    if (part && !region) return <FramePartPane key={`${part.collection}:${part.id}`} part={part} />
    // A selected region shows its pane. Without a selection, a panel region (a form's settings) shows its fields.
    const shownRegion = region ?? runtime.regions?.config.find((r) => r.panel)?.name ?? null
    return shownRegion && runtime.regions ? <RegionPane key={shownRegion} regions={runtime.regions} name={shownRegion} /> : <EmptyState />
  }

  if (several && !contentMode) return <SelectionPane />

  return (
    // `key` remounts the inputs per block, so input state (loaded documents) never leaks between blocks.
    <div key={block.id} className="builder-editor__block-pane">
      <BlockHeader block={block} />
      <BlockProblems blockId={block.id} />
      <EditingBanner blockId={block.id} />
      <AbTestBanner blockId={block.id} />
      <LocaleNote blockId={block.id} tab={tab} />
      {/* A Payload blocks field holds the blocks' own fields only: no tabs, the content shows; blocks with class keys add Styles. */}
      {!contentMode && tabs.length > 1 && <Tabs value={tab} onChange={setTab} options={tabs.map((id) => ({ id, label: TAB_LABELS[id] }))} />}
      {tab === 'content' && block.type === AB_TEST_BLOCK && <AbTestPanel block={block} />}
      {tab === 'content' && !isAbBlock(block.type) && <BlockContentFields block={block} />}
      {tab === 'content' && block.type === AB_TEST_BLOCK && !contentMode && <BlockContentFields block={block} />}
      {tab === 'content' && block.type === AB_TEST_BLOCK && <AbTestSettings block={block} />}
      {tab === 'content' && block.type === SECTION_REF_BLOCK && <ComponentValuesPanel block={block} />}
      {tab === 'content' && !contentMode && !tabs.includes('styles') && !isAbBlock(block.type) && <NoStylesNote type={block.type} styled={styled} />}
      {tab === 'styles' && <StyleFields block={block} />}
      {tab === 'motion' && (
        <Suspense fallback={null}>
          <MotionPanel blockId={block.id} blockType={block.type} motion={block.motion} />
        </Suspense>
      )}
      {tab === 'advanced' && <AdvancedFields block={block} />}
    </div>
  )
}

const TAB_LABELS: Record<BlockTab, string> = { content: 'Content', styles: 'Styles', motion: 'Motion', advanced: 'Advanced' }

/** Why a block has no Styles tab, under its content. `styled`: the layout field keeps classes for this block type. */
function NoStylesNote({ type, styled }: { type: string; styled: boolean }) {
  const text = !styled
    ? 'No Styles: this page keeps only the content of each block. The site’s code sets the design.'
    : type === SECTION_REF_BLOCK
      ? 'No Styles: the saved section sets the design. Use Edit saved section to change it.'
      : 'No Styles: the site’s code sets the design of this block.'
  return <p className="builder-editor__hint builder-editor__no-styles">{text}</p>
}

/** What stopped the last publish, for this block. */
function BlockProblems({ blockId }: { blockId: string }) {
  const runtime = useRuntime()
  const problems = useValue(runtime.problems).filter((p) => p.blockId === blockId)
  if (problems.length === 0) return null
  return (
    <div className="builder-editor__block-problems" role="alert">
      <Icon name="warning" size={14} />
      <div>
        <p className="builder-editor__block-problems-title">Fix this to publish</p>
        <ul>
          {problems.map((p) => (
            <li key={p.message}>{p.message}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function BlockHeader({ block }: { block: Block }) {
  const runtime = useRuntime()
  const [renamingHere, setRenaming] = useState(false)
  // "Rename" in a block menu (or F2 outside the outline) renames here.
  const requested = useValueSelector(renameRequest(runtime), (r) => r?.where === 'inspector' && r.id === block.id)
  // Content mode does not rename blocks.
  const contentMode = useContentMode(runtime)
  const renaming = !contentMode && (renamingHere || requested)
  const endRename = () => {
    setRenaming(false)
    if (requested) renameRequest(runtime).set(null)
  }
  const typeLabel = runtime.blockLabel(block.type)
  const name = blockName(block, typeLabel)
  const kind = typeName(block, typeLabel)
  // The type shows under a custom name. The category is only for the Blocks tab: here it would
  // repeat the "Content" tab right below.
  const sub = block.label ? kind : null
  const tag = typeof block.props?.as === 'string' && block.props.as !== 'div' ? `<${block.props.as}>` : null

  return (
    <div className="builder-editor__block-head">
      <span className="builder-editor__block-icon">
        <BlockIcon name={runtime.blockIcon(block.type)} size={16} />
      </span>
      <span className="builder-editor__block-name">
        {renaming ? (
          <RenameInput block={block} placeholder={kind} onDone={endRename} />
        ) : contentMode ? (
          <span className="builder-editor__block-title">{name}</span>
        ) : (
          <button
            type="button"
            className="builder-editor__block-title"
            aria-label={`${name}. Rename the block`}
            data-tooltip="Rename"
            onClick={() => setRenaming(true)}
          >
            {name}
          </button>
        )}
        {(sub || tag) && (
          <span className="builder-editor__block-sub">
            {sub}
            {sub && tag ? ' · ' : ''}
            {tag && <code>{tag}</code>}
          </span>
        )}
      </span>
      {block.hidden && (
        <span className="builder-editor__pill" data-tooltip="Hidden on the site">
          <Icon name="eyeOff" size={12} /> Hidden
        </span>
      )}
      <MenuButton
        className="builder-editor__icon-button"
        triggerLabel="More actions"
        tooltip="More actions"
        label="Block actions"
        items={() => blockMenuEntries(runtime, block.id, 'inspector')}
        footer={
          <>
            Block ID <code>{block.id}</code>
          </>
        }
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  )
}

function StyleFields({ block }: { block: Block }) {
  const runtime = useRuntime()
  const def = getBlockDefinition(runtime.config.blocks, block.type)
  // The block's parts (styled slots and `parts` entries) are style targets next to the block.
  const parts = blockParts(def)
  const [target, setTarget] = useState<string | null>(null)
  const part = target && parts.some(({ name }) => name === target) ? target : null
  const blockStyles = def?.styles !== false
  // The canvas outlines the part the controls edit, while this panel shows.
  useEffect(() => {
    const store = styleTarget(runtime)
    store.set(part ? { blockId: block.id, part } : null)
    return () => store.set(null)
  }, [runtime, block.id, part])

  return (
    <div className="builder-editor__fields">
      {parts.length > 0 && (
        <Select
          aria-label="Style target"
          emptyLabel={blockStyles ? 'This block' : undefined}
          placeholder="Pick a part"
          value={part}
          onValueChange={setTarget}
          options={parts.map(({ name, label }) => ({
            value: name,
            label,
            ...(block.partClassName?.[name] ? { suffix: <span className="builder-styles__dot" aria-label="has classes" /> } : {}),
          }))}
        />
      )}
      {!part && blockStyles && <DroppedClassesNote block={block} />}
      {part ? (
        <StylesPanel key={part} block={block} part={part} />
      ) : !blockStyles ? (
        <p className="builder-editor__hint">Pick a part to style. The block itself takes no classes.</p>
      ) : (
        <StylesPanel block={block} />
      )}
    </div>
  )
}

/**
 * A warning when the block's component drops its classes (`classesOnCanvas`): no change here can
 * show. Checked a moment after each class change or canvas update, once the canvas has rendered.
 */
function DroppedClassesNote({ block }: { block: Block }) {
  const runtime = useRuntime()
  const measurement = useValue(runtime.measurement)
  const className = block.className?.trim()
  // The pane mounts per block: a selected block is already on the canvas, so the first render knows
  // the answer and the warning never pushes the panel down a moment after the click.
  const [dropped, setDropped] = useState(() => Boolean(className) && classesOnCanvas(runtime.iframeRef.current?.contentDocument, block.id) === false)
  useEffect(() => {
    // Without classes no element gets the marker. Without a measurement the canvas has not rendered.
    if (!className || !measurement) return
    const timer = setTimeout(() => setDropped(classesOnCanvas(runtime.iframeRef.current?.contentDocument, block.id) === false), 300)
    return () => clearTimeout(timer)
  }, [runtime, block.id, className, measurement])
  if (!dropped || !className) return null
  return (
    <div className="builder-editor__block-problems builder-editor__block-problems--warning" role="note">
      <Icon name="warning" size={14} />
      <p>
        Changes here do not show on the canvas: the block’s component does not use its classes. A developer must put <code>className</code> on the
        component’s element.
      </p>
    </div>
  )
}

/** The canvas element's CSS display, or null: the display a block shows again with after a hidden size. */
function canvasDisplay(runtime: Runtime, blockId: string): string | null {
  const doc = runtime.iframeRef.current?.contentDocument
  const el = doc?.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
  return el && doc?.defaultView ? doc.defaultView.getComputedStyle(el).display : null
}

/**
 * "Hide on phones / tablets / desktops": the Display classes the Styles panel writes for those
 * screen sizes (`screenHide.ts`), one undo step per box.
 */
function ScreenHideFields({ block }: { block: Block }) {
  const runtime = useRuntime()
  const entry = useStyleTokens(runtime.config.tokensEndpoint)
  const tokens = useMemo(() => withFallback(entry.tokens), [entry.tokens])
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  const hidden = hiddenRanges(block.className, tokens)
  const labels: Record<ScreenRange, string> = {
    phone: `Hide on phones (under ${widths.md} px)`,
    tablet: `Hide on tablets (${widths.md} to ${widths.lg - 1} px)`,
    desktop: `Hide on desktops (${widths.lg} px and up)`,
  }
  const toggle = (range: ScreenRange, hide: boolean) => {
    const current = findBlock(runtime.store.getState().layout, block.id)?.className ?? ''
    const next = setHiddenOn(current, range, hide, { tokens, shownDisplay: displayValue(canvasDisplay(runtime, block.id)) })
    writeClassName(runtime, { blockId: block.id }, next)
  }
  return SCREEN_RANGES.map(({ id }) => (
    <CheckboxInput
      key={id}
      id={`builder-${block.id}-hide-${id}`}
      name={`builder.${block.id}.hide.${id}`}
      label={labels[id]}
      checked={hidden[id]}
      onToggle={(e: ChangeEvent<HTMLInputElement>) => toggle(id, e.target.checked)}
    />
  ))
}

/**
 * Where the block shows, its ARIA attributes, and in a folded "Code" group its HTML id and data
 * attributes (`block.attrs`). The id is stored only when it is valid and no other block of the
 * page has it.
 */
function AdvancedFields({ block }: { block: Block }) {
  const runtime = useRuntime()
  const def = getBlockDefinition(runtime.config.blocks, block.type)
  const layout = useEditor(runtime.store, (s) => s.layout)
  const stored = block.attrs?.id ?? ''
  // `source` is the stored id the draft belongs to: another stored id (undo, AI edit) replaces the draft.
  const [draft, setDraft] = useState({ text: stored, source: stored })
  if (draft.source !== stored) setDraft({ text: stored, source: stored })
  const idProblem = (text: string): string | null => {
    if (!text) return null
    const owner = htmlIdsOf(layout.blocks).get(text)
    if (owner && owner !== block.id) return `Another block of this page has the id "${text}".`
    return htmlIdProblem(text)
  }
  const problem = idProblem(draft.text.trim())
  const setAttr = (attrs: NonNullable<Extract<Operation, { type: 'update' }>['attrs']>) => runtime.store.apply({ type: 'update', id: block.id, attrs })
  // A block without an element of its own (styles: false) has no classes to hide it by screen size.
  const screens = def?.styles !== false
  // A live saved section renders only the section's blocks: no element for ARIA, an id or data attributes.
  const ownElement = block.type !== SECTION_REF_BLOCK
  // The Code group starts open when it holds something, so a set id never hides.
  const hasCode = Boolean(
    stored ||
      (block.attrs?.data && Object.keys(block.attrs.data).length > 0) ||
      (block.attrs?.style && Object.keys(block.attrs.style).length > 0) ||
      Object.keys(block.bindings ?? {}).some((key) => key.startsWith('$attrs.')),
  )

  return (
    <div className="builder-editor__fields">
      <div className="builder-advanced__hide">
        <CheckboxInput
          id={`builder-${block.id}-hidden`}
          name={`builder.${block.id}.hidden`}
          label="Hide at all screen sizes"
          checked={block.hidden === true}
          onToggle={(e: ChangeEvent<HTMLInputElement>) => runtime.store.apply({ type: 'update', id: block.id, hidden: e.target.checked })}
        />
        {screens && <ScreenHideFields block={block} />}
        <p className="field-description">
          {screens
            ? 'The site does not show the block at these sizes. A screen size box sets Display to None for that size, as in Styles.'
            : 'The site does not show this block.'}
        </p>
      </div>
      {def?.slots && Object.keys(def.slots).length > 0 && (
        <div>
          <CheckboxInput
            id={`builder-${block.id}-editable-items`}
            name={`builder.${block.id}.editableItems`}
            label="Editors can add, remove and reorder its items"
            checked={block.editableItems === true}
            onToggle={(e: ChangeEvent<HTMLInputElement>) => runtime.store.apply({ type: 'update', id: block.id, editableItems: e.target.checked })}
          />
          <p className="field-description">For lists like FAQs or team cards. Editors can copy, delete and reorder the items, but not restyle them.</p>
        </div>
      )}
      {ownElement && (
        <>
          <AttrBindSlot block={block} target="$attrs.ariaLabel" label="ARIA label">
            <TextInput
              description="The name screen readers read, for example for a link that shows only an icon."
              label="ARIA label"
              onChange={(e: ChangeEvent<HTMLInputElement>) => setAttr({ ariaLabel: e.target.value || null })}
              path={`builder.${block.id}.attrs.ariaLabel`}
              value={block.attrs?.ariaLabel ?? ''}
            />
          </AttrBindSlot>
          <CheckboxInput
            id={`builder-${block.id}-aria-hidden`}
            name={`builder.${block.id}.attrs.ariaHidden`}
            label="Hide from screen readers"
            checked={block.attrs?.ariaHidden === true}
            onToggle={(e: ChangeEvent<HTMLInputElement>) => setAttr({ ariaHidden: e.target.checked || null })}
          />
          <FieldSection label="Code" description="For developers: an id for links to this block, and attributes for the site’s scripts." collapsed={!hasCode}>
            <AttrBindSlot block={block} target="$attrs.id" label="HTML id">
            <div>
              <TextInput
                description='Links to this block with "#id", for example "contact".'
                label="HTML id"
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const text = e.target.value
                  const id = text.trim()
                  if (id === stored || idProblem(id)) {
                    setDraft({ text, source: stored })
                    return
                  }
                  setDraft({ text, source: id })
                  setAttr({ id: id || null })
                }}
                path={`builder.${block.id}.attrs.id`}
                showError={problem !== null}
                value={draft.text}
              />
              {problem && <InputError>{problem}</InputError>}
            </div>
            </AttrBindSlot>
            <DataAttributesField block={block} onChange={(data) => setAttr({ data: data ?? null })} />
            <StyleVariablesField block={block} onChange={(style) => setAttr({ style: style ?? null })} />
            <BoundVariables block={block} />
          </FieldSection>
        </>
      )}
    </div>
  )
}

/**
 * `block.attrs.data` as text, one `name=value` per line. Each valid edit is stored at once; text
 * with an error stays in the field with the message and is not stored.
 */
function DataAttributesField({ block, onChange }: { block: Block; onChange: (data: Record<string, string> | undefined) => void }) {
  const stored = block.attrs?.data
  const [draft, setDraft] = useState(() => ({ text: dataText(stored), source: stored, error: null as string | null }))
  // Another change (undo, AI edit) replaced the stored value: show it. Compared as text, because
  // the store keeps a copy of our own edit, and the user's half-typed line must stay.
  if (dataText(stored) !== dataText(draft.source)) setDraft({ text: dataText(stored), source: stored, error: null })
  return (
    <div>
      <TextareaInput
        description='One per line, for example "morph=case-1". The site gets data-morph="case-1" on this block, for its own scripts and link components.'
        label="Data attributes"
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
          const text = e.target.value
          const parsed = parseDataText(text)
          if (typeof parsed === 'string') {
            setDraft({ text, source: stored, error: parsed })
            return
          }
          setDraft({ text, source: parsed, error: null })
          onChange(parsed)
        }}
        path={`builder.${block.id}.attrs.data`}
        rows={3}
        showError={draft.error !== null}
        value={draft.text}
      />
      {draft.error && <InputError>{draft.error}</InputError>}
    </div>
  )
}

/**
 * `block.attrs.style` as text, one `--name: value` per line: CSS variables the block's classes read
 * (`bg-(--paint)`). Each valid edit is stored at once; text with an error stays with the message.
 */
function StyleVariablesField({ block, onChange }: { block: Block; onChange: (style: Record<string, string> | undefined) => void }) {
  const stored = block.attrs?.style
  const [draft, setDraft] = useState(() => ({ text: styleText(stored), source: stored, error: null as string | null }))
  if (styleText(stored) !== styleText(draft.source)) setDraft({ text: styleText(stored), source: stored, error: null })
  return (
    <div>
      <TextareaInput
        description='One per line, for example "--paint: #c2410c". Classes read them, for example bg-(--paint).'
        label="CSS variables"
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
          const text = e.target.value
          const parsed = parseStyleText(text)
          if (typeof parsed === 'string') {
            setDraft({ text, source: stored, error: parsed })
            return
          }
          setDraft({ text, source: parsed, error: null })
          onChange(parsed)
        }}
        path={`builder.${block.id}.attrs.style`}
        rows={2}
        showError={draft.error !== null}
        value={draft.text}
      />
      {draft.error && <InputError>{draft.error}</InputError>}
    </div>
  )
}

const STYLE_BINDING = '$attrs.style.'

/**
 * CSS variables that take their value from a field of the document, a list item or a row
 * (`$attrs.style.--<name>` bindings): each bound one as a chip, and a name input with a bind
 * button for a new one. Only where the block has data to bind to.
 */
function BoundVariables({ block }: { block: Block }) {
  const scope = useBindingScope(block)
  const [name, setName] = useState('')
  const keys = Object.keys(block.bindings ?? {}).filter((key) => key.startsWith(STYLE_BINDING))
  const typed = name.trim()
  const variable = typed.startsWith('--') ? typed : `--${typed}`
  const problem = typed ? styleNameProblem(variable) : null
  const target = `${STYLE_BINDING}${variable}`
  // The typed variable got its binding: it shows in the list, so the input starts again.
  if (typed && !problem && block.bindings?.[target]) setName('')
  if (!scope?.collection && keys.length === 0) return null
  const input = (
    <TextInput
      description="A CSS variable whose value comes from a field, for example --paint from a colour field. Type the name, then pick the field."
      label="Bound CSS variable"
      onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
      path={`builder.${block.id}.attrs.boundStyle`}
      showError={problem !== null}
      value={name}
    />
  )
  return (
    <div className="builder-advanced__bound-variables">
      {keys.map((key) => (
        <AttrBindSlot key={key} block={block} target={key} label={key.slice(STYLE_BINDING.length)}>
          <p className="field-description">When the field is empty, the variable is not set.</p>
        </AttrBindSlot>
      ))}
      {scope?.collection && (
        <div>
          {typed && !problem ? (
            <AttrBindSlot block={block} target={target} label={variable}>
              {input}
            </AttrBindSlot>
          ) : (
            input
          )}
          {problem && <InputError>{problem}</InputError>}
        </div>
      )}
    </div>
  )
}