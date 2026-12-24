// The endpoints the editor's styling reads: the canvas CSS input, the style tokens and the theme.

import type { Endpoint, Payload, PayloadRequest } from 'payload'

import { applyFontFamilies, getCanvasCssInput, type CssOptions, type FontFamilies } from '../css'
import { THEME_PATH, type ThemeServerConfig } from '../theme/config'
import { themeFontFamilies, themeOutput, type ThemeData } from '../theme/css'
import { themeStyleTokens, withThemeVariables } from '../theme/server'
import { variableUsageEndpoint } from '../theme/usage'

export const CANVAS_CSS_PATH = '/builder/canvas-css'
export const STYLE_TOKENS_PATH = '/builder/style-tokens'

/** A CSS endpoint's failure as a message the editor shows and the server logs, not a bare 500. */
function cssFailure(req: PayloadRequest, what: string, error: unknown): Response {
  const message = `[websiteBuilder] ${what} could not be built: ${error instanceof Error ? error.message : String(error)}`
  req.payload.logger.error(message)
  return Response.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
}

type StyleEndpointsArgs = {
  css: CssOptions
  theme: ThemeServerConfig | null
  /** `css.fontFamilies` of websiteBuilder(). */
  fontFamilies?: (payload: Payload) => FontFamilies | Promise<FontFamilies>
}

export function styleEndpoints({ css, theme, fontFamilies }: StyleEndpointsArgs): Endpoint[] {
  /** The theme's font families for the Styles panel. Empty without a theme or when the read fails. */
  const themeFamilies = async (payload: Payload): Promise<FontFamilies> => {
    if (!theme) return {}
    const doc = await payload.findGlobal({ slug: theme.slug as never, depth: 0 }).catch(() => null)
    return themeFontFamilies(doc as ThemeData | null)
  }
  return [
    {
      path: CANVAS_CSS_PATH,
      method: 'get',
      handler: async (req) => {
        if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        // With the theme's variables, so `bg-brand` works on the canvas. Not cached: a theme save changes it.
        try {
          const input = await getCanvasCssInput(await withThemeVariables(req.payload, css))
          return Response.json(input, { headers: { 'Cache-Control': 'private, no-cache' } })
        } catch (error) {
          return cssFailure(req, 'The canvas CSS', error)
        }
      },
    },
    {
      path: STYLE_TOKENS_PATH,
      method: 'get',
      handler: async (req) => {
        if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        let tokens: Awaited<ReturnType<typeof themeStyleTokens>>
        try {
          tokens = await themeStyleTokens(req.payload, css)
        } catch (error) {
          return cssFailure(req, 'The style tokens', error)
        }
        const custom = await Promise.resolve(fontFamilies?.(req.payload)).catch(() => undefined)
        const fonts = applyFontFamilies(tokens.fonts, { ...(await themeFamilies(req.payload)), ...custom })
        // Not cached by the browser: the fonts follow the theme global.
        return Response.json({ ...tokens, fonts }, { headers: { 'Cache-Control': 'private, no-cache' } })
      },
    },
    ...(theme
      ? [
          variableUsageEndpoint(),
          {
            // The theme as CSS and a Google Fonts URL, for ThemeLive in the canvas. Read access applies.
            path: THEME_PATH,
            method: 'get' as const,
            handler: async (req: PayloadRequest) => {
              const doc = await req.payload.findGlobal({ slug: theme.slug as never, depth: 0, req, overrideAccess: false }).catch(() => null)
              if (!doc) return Response.json({ error: 'Not found' }, { status: 404 })
              return Response.json(themeOutput(doc as ThemeData, { darkSelector: theme.darkSelector }), { headers: { 'Cache-Control': 'no-store' } })
            },
          },
        ]
      : []),
  ]
}
