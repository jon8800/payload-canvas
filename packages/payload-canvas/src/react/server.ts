// Server-only helpers: `payload-canvas/react/server`. They call Payload's Local API, so
// keep them out of client components (the main entry stays client-safe).

import type { Payload } from 'payload'
import { siteCssConfigOf } from '../plugin'
import { collectClasses, type BlockDefinition, type Layout } from '../core'
import { compileClasses } from '../css'
import { withThemeVariables } from '../theme/server'
import { loadClassesSheet } from './classes/ClassesStyle'
import { builderConfigOf } from '../live/document'
import { savedFormIds, savedFormsClasses } from '../forms/pageSync'
import { savedSectionsSlugOf } from '../blocks/builtins/sectionRef'
import { attachSections } from './render/sections'
import { pageCssPath, storePageCss } from '../css/pageSheet'

export { loadLayoutData, resolveFormRedirect, type LoadLayoutOptions, type ResolveFormRedirectOptions } from './render/resolve'
export { loadTemplate, type LoadedTemplate, type LoadTemplateArgs } from './render/templates'
export { loadedLists, type LoadedList } from './render/lists'
export { localeArgs, localizeLayout, type RenderLocale } from './render/locale'
export { createCanvasServer, type CanvasFrameArgs, type CanvasServerOptions, type PageDataArgs } from './render/canvasServer'
export { sitePart, siteRegion, type FramePart, type PartMark, type RegionMark } from './render/regions'
export type { CanvasServerRequest, CanvasServerResponse, CanvasServerSingleRequest } from './render/canvasServerTypes'
export { MAX_BATCH_REQUESTS } from './render/canvasServerTypes'
export { loadTheme, ThemeStyle, ThemeTags, type LoadedTheme, type ThemeStyleProps } from './theme/ThemeStyle'
export { ClassesStyle, ClassesTags, classesCacheTag, CLASSES_PRECEDENCE, loadClassesSheet, type ClassesStyleProps } from './classes/ClassesStyle'
export { DEFAULT_CLASSES_CACHE_TAG } from '../classes/config'

export { pageCssHash, prunePageCss, PAGE_CSS_KEEP_MS, PAGE_CSS_PATH } from '../css/pageSheet'
export { PAGE_CSS_PRECEDENCE } from './render/ActiveStylesheet'

/** The page CSS props for `RenderLayout`: a file address (`cssHref`), or the CSS itself (`css`). */
export type PageCssProps = { css?: string | null; cssHref?: string | null }

export type PageCssLinkOptions = {
  /** Origin to put before the API path, for a site on another host than Payload. Default: none (same origin). */
  origin?: string
}

/**
 * The page's generated CSS as a cached file, for `RenderLayout`: `{ cssHref }`, spread into it.
 *
 * A `<style>` tag sends its CSS twice: in the HTML and again in the React Server Components payload
 * that Next.js puts in the same HTML. The file sends the CSS once, and the browser keeps it for the
 * next visit. It is stored in Payload's key-value store (`payload.kv`) under a hash of the CSS, and
 * served by the plugin at `{api}/builder/page-css/<hash>.css`.
 *
 * Use it for published pages. A draft or live preview changes its CSS with each edit, so keep
 * `css` there. When the store fails, it logs a warning and returns `{ css }`, so the page still
 * has its styles. `{}` without CSS.
 */
export async function pageCssLink(payload: Payload, css: string | null | undefined, options: PageCssLinkOptions = {}): Promise<PageCssProps> {
  if (!css) return {}
  try {
    const hash = await storePageCss(payload, css)
    return { cssHref: `${options.origin ?? ''}${pageCssPath(payload, hash)}` }
  } catch (error) {
    payload.logger.warn({ err: error, msg: '[builder] Could not store the page CSS as a file. The page has it in a <style> tag.' })
    return { css }
  }
}

/** One layout rendered on a page, with the CSS stored for it (used when the compile is not possible). */
export type PageCssPart = { layout: Layout; css?: string | null } | null | undefined

/**
 * One stylesheet for every layout a page renders (for example header, page or template, footer).
 *
 * Each layout's stored CSS is complete on its own, but several `<style>` tags on one page break
 * Tailwind's order: a later sheet's `text-lg` beats an earlier sheet's `md:text-xl`. Compiling
 * the union of the classes once keeps every variant after its base class, as on the canvas.
 *
 * The classes of the live saved sections a layout shows (`sectionRef`, nested ones too) count:
 * their blocks are loaded the same way `loadLayoutData` loads them. Nothing here is cached by
 * document, so a changed saved section shows in the next compile; a site that caches its pages
 * clears them when a saved section changes (the `savedSections.hooks` option). Pass the layouts
 * `loadLayoutData` returned: their sections are in them already, so they are not loaded again.
 *
 * Uses the plugin's CSS options (the Tailwind entry and plugins) from the Payload config. The
 * result is cached by class set, so a page costs one compile per distinct set of classes.
 * Without the plugin, or when the compile fails, it returns the stored CSS of the parts joined.
 * `null` when there is nothing to output.
 */
export async function compilePageCss(payload: Payload, parts: readonly PageCssPart[]): Promise<string | null> {
  const present = parts.filter((part): part is NonNullable<PageCssPart> => Boolean(part))
  const stored = () => present.map((part) => part.css ?? '').filter(Boolean).join('\n') || null
  const config = siteCssConfigOf(payload)
  if (!config) return stored()
  const layouts = await Promise.all(present.map((part) => withSavedSections(payload, part.layout, config.blocks)))
  const classes = new Set<string>()
  for (const layout of layouts) for (const name of collectClasses(layout, config.blocks)) classes.add(name)
  // A Form block that shows a saved form renders that form's fields: their classes count too.
  for (const name of await savedFormClasses(payload, layouts)) classes.add(name)
  if (classes.size === 0) return null
  try {
    // Editable classes come from their own stylesheet (`ClassesStyle`): the page leaves them out.
    const sheet = await loadClassesSheet(payload).catch(() => null)
    return (await compileClasses([...classes], await withThemeVariables(payload, config.css), { exclude: sheet?.names ?? [] })) || null
  } catch (error) {
    payload.logger.error({ err: error, msg: '[builder] Page CSS compile failed. Using the stored CSS of each layout.' })
    return stored()
  }
}

/**
 * The layout with the blocks of its live saved sections in their runtime slots (`attachSections`),
 * so their classes are collected. The layout as it is when they cannot be loaded.
 */
async function withSavedSections(payload: Payload, layout: Layout, blocks: readonly BlockDefinition[]): Promise<Layout> {
  const collection = savedSectionsSlugOf(payload.config)
  if (!collection) return layout
  try {
    return await attachSections(layout, blocks, async (slug, ids) => {
      // Full access, as in `loadLayoutData`: only the class names of the blocks leave this read, as CSS.
      const { docs } = await payload.find({ collection: slug as never, where: { id: { in: ids } }, depth: 0, limit: ids.length, pagination: false, select: { blocks: true } as never, overrideAccess: true })
      return new Map((docs as Array<Record<string, unknown>>).map((doc) => [doc.id as string | number, doc]))
      // A layout from `loadLayoutData` has its sections already: no second query.
    }, collection, { keepLoaded: true })
  } catch (error) {
    payload.logger.error({ err: error, msg: '[builder] Could not load the saved sections of a layout for its CSS.' })
    return layout
  }
}

/** The classes of the fields of the saved forms the layouts show ("Use a saved form"). One query. */
async function savedFormClasses(payload: Payload, layouts: readonly Layout[]): Promise<string[]> {
  const forms = builderConfigOf(payload)?.pageForms?.collection
  const ids = savedFormIds(layouts)
  if (!forms || ids.length === 0) return []
  try {
    // Full access: only the class names of the fields leave this read, as CSS.
    const { docs } = await payload.find({ collection: forms as never, where: { id: { in: ids } }, depth: 0, limit: ids.length, pagination: false, select: { fields: true } as never, overrideAccess: true })
    return savedFormsClasses(docs as unknown as Array<Record<string, unknown>>)
  } catch {
    return []
  }
}
