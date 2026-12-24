// The theme's design variables on the server: read once per Payload instance (a theme save clears
// the cache), and added to the CSS options of every Tailwind compile. Server-only, no Next imports.

import type { Payload } from 'payload'

import type { StyleTokens } from '../core/types'
import { getStyleTokens, type CssOptions } from '../css'
import { themeConfigOf } from './config'
import { themeFontFamilies, type ThemeData } from './css'
import { schemeTokens, type SchemeToken } from './schemes'
import { cleanVariables, variablesThemeCss, variableTokens, type ThemeVariable } from './variables'

/** On the Payload instance (not a module map), so every copy of this module shares it. */
const CACHE = Symbol.for('payload-canvas.themeVariables')
/** Other server processes see a theme save after at most this long. */
const TTL_MS = 10_000

/** The theme's colours (as set, hex) and font families, for AI agents. */
export type ThemeLook = { colors: Record<string, string>; fonts: Record<string, string> }
type Loaded = { variables: ThemeVariable[]; schemes: SchemeToken[]; look: ThemeLook | null }
type Holder = { [CACHE]?: { at: number; value: Promise<Loaded> } }

const NOTHING: Loaded = { variables: [], schemes: [], look: null }

/** The theme's usable variables. Empty with `theme: false` or when the global cannot be read. */
export const themeVariablesOf = (payload: Payload): Promise<ThemeVariable[]> => loadTheme(payload).then((theme) => theme.variables)

/** The theme's colour schemes for the editor and the AI. Empty like `themeVariablesOf`. */
export const themeSchemesOf = (payload: Payload): Promise<SchemeToken[]> => loadTheme(payload).then((theme) => theme.schemes)

/** The theme's colours and fonts. Null when it sets none. */
export const themeLookOf = (payload: Payload): Promise<ThemeLook | null> => loadTheme(payload).then((theme) => theme.look)

function lookOf(theme: ThemeData | null): ThemeLook | null {
  const colors = Object.fromEntries(Object.entries(theme?.colors ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''))
  const fonts = themeFontFamilies(theme)
  return Object.keys(colors).length > 0 || Object.keys(fonts).length > 0 ? { colors, fonts } : null
}

function loadTheme(payload: Payload): Promise<Loaded> {
  // A stub without a config (some unit tests call hooks with one) has no theme.
  const config = payload?.config ? themeConfigOf(payload) : null
  if (!config) return Promise.resolve(NOTHING)
  const holder = payload as unknown as Holder
  const cached = holder[CACHE]
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value
  const value = payload
    .findGlobal({ slug: config.slug as never, depth: 0, overrideAccess: true })
    .then((doc) => {
      const theme = doc as (ThemeData & { variables?: unknown }) | null
      return { variables: cleanVariables(theme?.variables), schemes: schemeTokens(theme), look: lookOf(theme) }
    })
    .catch(() => NOTHING)
  holder[CACHE] = { at: Date.now(), value }
  return value
}

/** Forgets the cached variables (after a theme save). */
export function forgetThemeVariables(payload: Payload): void {
  delete (payload as unknown as Holder)[CACHE]
}

/**
 * The CSS options with the theme's variables registered (`themeCss`), so the compile knows
 * `bg-brand`, `p-gutter` and `font-display`. The options as they are without variables.
 */
export async function withThemeVariables(payload: Payload, css: CssOptions): Promise<CssOptions> {
  const themeCss = variablesThemeCss(await themeVariablesOf(payload))
  return themeCss ? { ...css, themeCss } : css
}

/** The Styles panel's tokens with the theme's variables: their names in the token lists, and `variables`. */
export async function themeStyleTokens(payload: Payload, css: CssOptions): Promise<StyleTokens> {
  const [{ variables, schemes }, tokens] = await Promise.all([loadTheme(payload), withThemeVariables(payload, css).then(getStyleTokens)])
  return { ...tokens, ...(variables.length > 0 ? { variables: variableTokens(variables) } : {}), ...(schemes.length > 0 ? { schemes } : {}) }
}
