// Colour schemes of the theme: a second (or third) set of the site's colours, for example "Dark"
// or "Sand", that a section can switch to. Pure and client-safe.
//
// - Output: one rule per scheme that sets the colour variables on `[data-scheme="dark"]`, so every
//   `bg-background`, `text-foreground` and `bg-primary` inside follows. It needs an app CSS whose
//   colours read the variables where they are used (`@theme inline`, as shadcn/ui sets it up).
// - A block switches with the HTML attribute `data-scheme` (`attrs.data.scheme`), so no block
//   component has to know about schemes.
// - In a dark scheme the design variables use their dark values.

import { deriveColors, formatOklch, hexToOklchValue, type Oklch, type ThemeColors } from './colors'
import { variableDeclarations } from './variables'

/** One scheme as the theme global stores it. */
export type ThemeScheme = {
  name?: string | null
  colors?: ThemeColors | null
  id?: string | null
}

/** What the editor and the AI see of a scheme. The colours are for a preview. */
export type SchemeToken = { id: string; label: string; background: string; foreground: string; primary: string }

/** The `data-*` attribute (without `data-`) that puts a block in a scheme. */
export const SCHEME_ATTRIBUTE = 'scheme'

export const SCHEMES_MAX = 8

export const SCHEMES_NOTE =
  'Colour schemes of the theme. attrs { "data": { "scheme": "<id>" } } puts a block in one: its background, text and every theme colour inside follow. Prefer it over recolouring each block of a section.'

/** "Dark green" → "dark-green". Empty without letters or digits. */
export function schemeId(name: unknown): string {
  return typeof name === 'string'
    ? name
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
    : ''
}

const CORE = ['primary', 'secondary', 'accent', 'muted', 'destructive', 'background', 'foreground'] as const

const filled = (colors: ThemeColors | null | undefined): ThemeColors =>
  Object.fromEntries(CORE.flatMap((key) => (hexToOklchValue(colors?.[key]) ? [[key, colors![key]]] : [])))

/** The usable schemes: a name, a colour, the first of each id. */
export function cleanSchemes(list: unknown): { id: string; label: string; colors: ThemeColors }[] {
  if (!Array.isArray(list)) return []
  const out: { id: string; label: string; colors: ThemeColors }[] = []
  for (const item of (list as (ThemeScheme | null)[]).slice(0, SCHEMES_MAX)) {
    const id = schemeId(item?.name)
    const colors = filled(item?.colors)
    if (!id || Object.keys(colors).length === 0 || out.some((s) => s.id === id)) continue
    out.push({ id, label: String(item!.name).trim(), colors })
  }
  return out
}

function toHex({ l, c, h }: Oklch): string {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S]
  return `#${rgb
    .map((v) => {
      const gamma = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
      return Math.round(Math.min(1, Math.max(0, gamma)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

const isDark = (color: Oklch | null) => color !== null && color.l < 0.5

/**
 * The other side of a set of colours: a dark scheme from light colours, a light one from dark
 * colours. The background keeps a hint of the brand's hue, and the brand colour gets the
 * lightness it needs to stand out. A start the person can change.
 */
export function oppositeColors(base: ThemeColors | null | undefined): ThemeColors {
  const background = hexToOklchValue(base?.background) ?? { l: 1, c: 0, h: 0 }
  const foreground = hexToOklchValue(base?.foreground) ?? { l: 0.15, c: 0, h: 0 }
  const primary = hexToOklchValue(base?.primary)
  const toDark = !isDark(background)
  const hue = primary && primary.c > 0.02 ? primary.h : foreground.h
  const tint = Math.min(0.03, Math.max(foreground.c, (primary?.c ?? 0) * 0.15))
  const surface = (l: number) => toHex({ l, c: tint, h: hue })
  /** Brand colours: light enough on dark, dark enough on light, the same hue. */
  const lift = (color: Oklch | null) => (color ? toHex({ ...color, l: toDark ? Math.max(color.l, 0.72) : Math.min(color.l, 0.5), c: Math.min(color.c, 0.17) }) : null)
  return {
    background: surface(toDark ? 0.19 : 0.985),
    foreground: toHex({ l: toDark ? 0.96 : 0.19, c: Math.min(0.012, background.c), h: background.h }),
    muted: surface(toDark ? 0.27 : 0.95),
    secondary: surface(toDark ? 0.31 : 0.92),
    accent: surface(toDark ? 0.31 : 0.92),
    ...(primary ? { primary: lift(primary)! } : {}),
    ...(hexToOklchValue(base?.destructive) ? { destructive: lift(hexToOklchValue(base?.destructive))! } : {}),
  }
}

/** The CSS rules of the schemes. Empty without schemes. */
export function schemesCss(theme: { colors?: ThemeColors | null; schemes?: unknown; variables?: unknown } | null | undefined): string {
  return cleanSchemes(theme?.schemes)
    .flatMap(({ id, colors }) => {
      // Colours the scheme leaves out come from the theme, so every derived colour fits the pair.
      const all = { ...filled(theme?.colors), ...colors }
      const dark = isDark(hexToOklchValue(all.background))
      const declarations = { ...Object.fromEntries(Object.entries(deriveColors(all)).map(([key, value]) => [`--${key}`, value])), ...(dark ? variableDeclarations(theme?.variables, 'dark') : variableDeclarations(theme?.variables)) }
      const body = Object.entries(declarations)
        .map(([key, value]) => `${key}: ${value};`)
        .join(' ')
      const selector = `[data-${SCHEME_ATTRIBUTE}="${id}"]`
      return [
        `:root:root ${selector}, :root:root${selector} { ${body} color-scheme: ${dark ? 'dark' : 'light'}; }`,
        // The surface itself: text and background, weaker than any class on the block.
        `@layer base { :where(${selector}) { color: var(--foreground); background-color: var(--background); } }`,
      ]
    })
    .join('\n')
}

const css = (hex: string | null | undefined, fallback: string) => {
  const color = hexToOklchValue(hex)
  return color ? formatOklch(color) : fallback
}

/** The schemes for the editor and the AI. */
export function schemeTokens(theme: { colors?: ThemeColors | null; schemes?: unknown } | null | undefined): SchemeToken[] {
  return cleanSchemes(theme?.schemes).map(({ id, label, colors }) => {
    const all = { ...filled(theme?.colors), ...colors }
    return { id, label, background: css(all.background, '#fff'), foreground: css(all.foreground, '#111'), primary: css(all.primary, css(all.foreground, '#111')) }
  })
}
