'use client'

// The Styles tab: while an editable class is edited, its banner; the screen size and state row
// (with the "?" for the label colours); the visual controls per style group; and last, for
// developers, the Code section: the classes field (a click on an editable class makes the controls
// edit it) and, while a class is edited, its other classes and custom CSS.

import { useEffect, useMemo, useRef, useState } from 'react'

import { bareClass, classTokens, mergeSiteClasses, type BuilderClass } from '../../../classes/shared'
import { findBlock, partClassNameOf, STYLE_PROPERTIES } from '../../../core'
import type { Block, StyleTokens } from '../../../core/types'
import { ClassManager } from '../classes/ClassManager'
import { useRuntime } from '../runtime'
import { useEditor } from '../store'
import { createValueStore, sameItems, useValue } from '../valueStore'
import { allSelected } from '../selection'
import { ClassBanner, ClassBar, ClassExtras, ClassMenu } from './ClassBar'
import { ClassCss } from './ClassCss'
import { ClassDialog } from './ClassDialog'
import { CodeSection, openCodeSection } from './CodeSection'
import { StylesContext, updateClassName, updateClassStyles, writeClassStyle, writeStyle, stylableClasses, type StylesContextValue } from './context'
import { createReader, sharedReader, variantKey } from './model'
import { stopEditorKeys } from './popover'
import { quietClasses } from './RawClasses'
import { StyleSections } from './sections'
import { BREAKPOINTS, breakpointAt, breakpointWidths, reloadStyleTokens, useStyleTokens, withFallback } from './tokens'
import { VariantBar } from './VariantBar'
import './styles.css'

const NO_CLASSES = createValueStore<BuilderClass[]>([])
const NO_TARGET = createValueStore<string | number | null>(null)

/** The editable classes a class string uses (also by a former name), in its order, once each. */
function classesOn(className: string, list: readonly BuilderClass[]): BuilderClass[] {
  const out: BuilderClass[] = []
  for (const token of classTokens(className)) {
    const name = bareClass(token)
    const item = list.find((c) => c.name === name) ?? list.find((c) => c.previousNames?.includes(name))
    if (item && !out.includes(item)) out.push(item)
  }
  return out
}

/** The theme's tokens with the editable classes as site classes (suggestions, labels, known names). */
const withClasses = (tokens: StyleTokens, list: readonly BuilderClass[]): StyleTokens =>
  list.length > 0 ? { ...tokens, siteClasses: mergeSiteClasses(list, tokens.siteClasses) } : tokens

/** `part`: edit the classes of that inner element (`partClassName`, see `blockParts`) instead of the block's. */
export function StylesPanel({ block, part = null }: { block: Block; part?: string | null }) {
  const runtime = useRuntime()
  const { tokensEndpoint } = runtime.config
  const entry = useStyleTokens(tokensEndpoint)
  const classes = runtime.classes
  const classList = useValue(classes?.list ?? NO_CLASSES)
  const targetId = useValue(classes?.target ?? NO_TARGET)
  const tokens = useMemo(() => withClasses(withFallback(entry.tokens), classList), [entry.tokens, classList])
  const variant = useEditor(runtime.store, (s) => s.variant)
  const frame = useValue(runtime.frame)
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  const canvasBreakpoint = frame.width > 0 ? breakpointAt(widths, frame.width) : 'base'
  // A part without classes of its own shows the classes it inherits (a field's input: its form's inputs).
  const inherited = useEditor(runtime.store, (s) => (part && !block.partClassName?.[part] ? partClassNameOf(s.layout, block.id, part, runtime.config.blocks) : ''))
  const blockClassName = (part ? block.partClassName?.[part] || inherited : block.className) ?? ''
  const own = useMemo(() => classesOn(blockClassName, classList), [blockClassName, classList])
  // The chips the classes field shows: the editable classes and the classes no control shows.
  const chipCount = useMemo(() => own.length + quietClasses(blockClassName, tokens, own).length, [own, blockClassName, tokens])
  // The class the controls edit: only one this block (or part) uses.
  const editing = targetId === null ? null : (own.find((c) => String(c.id) === String(targetId)) ?? null)
  const className = editing ? (editing.styles ?? '') : blockClassName
  const blockId = block.id
  // The classes field as one text box instead of chips (the Code section's "Edit as text").
  const [classesAsText, setClassesAsText] = useState(false)
  const [error] = useState(() => createValueStore<string | null>(null))
  const message = useValue(error)
  // Another block without the class: back to "This block". (The same block may miss the class for
  // a moment, while a rename reaches its layout.)
  const shownBlock = useRef(blockId)
  useEffect(() => {
    if (shownBlock.current === blockId) return
    shownBlock.current = blockId
    if (targetId !== null && !editing) classes?.target.set(null)
  }, [blockId, targetId, editing, classes])

  // With several blocks selected, a control shows a value only when all of them share it.
  const others = useEditor(
    runtime.store,
    (s) => (part || editing ? [] : allSelected(s).flatMap((id) => (id === blockId ? [] : (stylableClasses(runtime, findBlock(s.layout, id)) ?? [])))),
    sameItems,
  )
  const value = useMemo<StylesContextValue>(
    () => ({
      blockId,
      part,
      blockType: block.type,
      editingClass: editing,
      className,
      variant,
      tokens,
      read: others.length > 0 ? sharedReader([className, ...others].map((classes) => createReader(classes, variant, tokens))) : createReader(className, variant, tokens),
      canvasRead:
        others.length === 0 && BREAKPOINTS.indexOf(canvasBreakpoint) > BREAKPOINTS.indexOf(variant.breakpoint)
          ? createReader(className, { ...variant, breakpoint: canvasBreakpoint }, tokens)
          : null,
      canvasBreakpoint,
      set: (property, v, options) =>
        error.set(
          editing && classes
            ? writeClassStyle(classes, editing.id, variant, tokens, property, v, options)
            : writeStyle(runtime, { blockId, part }, variant, tokens, property, v, options),
        ),
      update: (key, change) => {
        error.set(null)
        if (editing && classes) updateClassStyles(classes, editing.id, change, `class:${editing.id}:${key}:${variantKey(variant)}`)
        else updateClassName(runtime, { blockId, part }, change, `style:${blockId}:${part ?? ''}:${key}:${variantKey(variant)}`)
      },
      error,
    }),
    [runtime, classes, editing, blockId, part, block.type, className, variant, tokens, error, canvasBreakpoint, others],
  )

  return (
    <StylesContext value={value}>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- only stops editor shortcuts from bubbling */}
      <div className="builder-styles" onKeyDown={stopEditorKeys}>
        {editing && classes && <ClassBanner item={editing} />}
        <VariantBar />
        {message && (
          <p className="builder-styles__hint builder-styles__hint--error" role="alert">
            {message}{' '}
            <button type="button" className="builder-styles__link" onClick={() => error.set(null)}>
              Dismiss
            </button>
          </p>
        )}
        {entry.error && (
          <p className="builder-styles__hint builder-styles__hint--error">
            Theme tokens did not load ({entry.error}).{' '}
            <button type="button" className="builder-styles__link" onClick={() => reloadStyleTokens(tokensEndpoint)}>
              Retry
            </button>
          </p>
        )}
        {STYLE_PROPERTIES.length > 0 ? (
          <StyleSections />
        ) : (
          <p className="builder-styles__hint">Visual style controls are not available yet. Edit the classes in Code below.</p>
        )}
        <CodeSection
          count={chipCount}
          actions={
            <ClassMenu
              asText={classesAsText}
              onAsText={(on) => {
                setClassesAsText(on)
                if (on) openCodeSection()
              }}
            />
          }
        >
          <ClassBar className={blockClassName} own={own} asText={classesAsText} />
          {editing && <ClassExtras item={editing} />}
          {editing && <ClassCss item={editing} />}
        </CodeSection>
      </div>
      {classes && <ClassDialog />}
      {classes && <ClassManager />}
    </StylesContext>
  )
}
