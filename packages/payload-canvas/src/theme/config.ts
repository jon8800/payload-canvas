// Theme option types and the keys shared by the plugin, the site helpers and the canvas.
// Client-safe: type imports only.
import type { GlobalConfig } from 'payload'

/** Default slug of the theme global. */
export const DEFAULT_THEME_SLUG = 'theme-settings'

/** Path of the theme endpoint below the API route: `GET {api}/builder/theme` returns `ThemeOutput`. */
export const THEME_PATH = '/builder/theme'

/** BroadcastChannel name. The theme's admin page posts on it after a save; `ThemeLive` listens. */
export const THEME_CHANNEL = 'payload-canvas:theme'

/** Server-only key in `config.custom` that holds `ThemeServerConfig`. */
export const THEME_CONFIG_KEY = 'websiteBuilderTheme'

export type ThemeOptions = {
  /** Slug of the theme global. Default "theme-settings". */
  slug?: string
  /** Label in the admin. Default "Theme". */
  label?: GlobalConfig['label']
  /** Default: anyone reads, signed-in users update. */
  access?: GlobalConfig['access']
  /** Merged into the global's `admin` (for example `group` or `livePreview`). */
  admin?: GlobalConfig['admin']
  /** Extra hooks. They run after the plugin's own hooks. */
  hooks?: GlobalConfig['hooks']
  /**
   * Cache tag the plugin revalidates after each theme save, with `revalidateTag(tag, { expire: 0 })`.
   * Tag your own cached theme reads with it. Default: the slug.
   */
  cacheTag?: string
  /**
   * Where the variables' dark values apply: a CSS selector, or a list of them, for the element
   * that turns dark mode on. The rule covers that element and everything inside it. Default
   * `'.dark'` (Tailwind's class strategy). For a site with its own attribute:
   * `darkSelector: '[data-tone=dark]'`.
   */
  darkSelector?: string | string[]
}

/** The default of `ThemeOptions.darkSelector`. */
export const DEFAULT_DARK_SELECTOR = '.dark'

/** The dark selectors of the options as a clean list. Throws a message that says what to fix. */
export function resolveDarkSelectors(value: ThemeOptions['darkSelector']): string[] {
  if (value === undefined) return [DEFAULT_DARK_SELECTOR]
  const list: unknown[] = Array.isArray(value) ? value : [value]
  if (list.length === 0) throw new Error('[websiteBuilder] `theme.darkSelector` is an empty list. Leave it out for `.dark`, or name at least one selector.')
  return list.map((item) => {
    const selector = typeof item === 'string' ? item.trim() : ''
    // A selector only: no rule body, no comment, no markup.
    if (!selector || /[{};<]|\/\*/.test(selector)) {
      throw new Error(
        `[websiteBuilder] \`theme.darkSelector\` must be CSS selectors, for example '[data-tone=dark]' or ['.dark', '[data-theme=dark]']. Not usable: ${JSON.stringify(item)}.`,
      )
    }
    return selector
  })
}

/** What the server helpers need. Stored under `THEME_CONFIG_KEY`. */
export type ThemeServerConfig = {
  slug: string
  cacheTag: string
  /** Full API path of the theme endpoint, e.g. "/api/builder/theme". */
  endpoint: string
  /** `ThemeOptions.darkSelector` as a list. Left out: `['.dark']`. */
  darkSelector?: string[]
}

/** The theme config the plugin stored on the Payload config. `null` without the plugin or with `theme: false`. */
export function themeConfigOf(payload: { config: { custom?: Record<string, unknown> } }): ThemeServerConfig | null {
  const value = payload.config.custom?.[THEME_CONFIG_KEY] as ThemeServerConfig | undefined
  return typeof value?.slug === 'string' ? value : null
}
