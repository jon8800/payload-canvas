import type { BlockDefinition } from '../core/types'
import type { CssOptions } from '../css'

/**
 * Server-only key in `config.custom`: what the site needs to compile one stylesheet for every
 * layout on a page (`compilePageCss` in `payload-canvas/react/server`).
 */
export const SITE_CSS_KEY = 'websiteBuilderCss'

/** The value under `SITE_CSS_KEY`. */
export type SiteCssConfig = { css: CssOptions; blocks: BlockDefinition[] }

/** Reads the site CSS config the plugin stored on the Payload config. `null` without the plugin. */
export function siteCssConfigOf(payload: { config: { custom?: Record<string, unknown> } }): SiteCssConfig | null {
  const value = payload.config.custom?.[SITE_CSS_KEY] as SiteCssConfig | undefined
  return value?.css && Array.isArray(value.blocks) ? value : null
}
