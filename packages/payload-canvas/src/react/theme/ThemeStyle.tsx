// Server-only: the theme global as CSS variables and Google Fonts links, for the `<head>`.
import { themeConfigOf, themeOutput, type ThemeData, type ThemeOutput } from '../../theme'
import { googleFontFaces } from '../../theme/fontFaces'
import type { Payload } from 'payload'
import { cache, Suspense } from 'react'

import { THEME_PRECEDENCE, themeStyleHref } from './constants'
import { ThemeLive } from './ThemeLiveLoader'

export type LoadedTheme = ThemeOutput & {
  /** The theme global (depth 0). */
  data: ThemeData
}

/**
 * Reads the theme global and turns it into CSS (`:root:root { --primary: …; … }`) and a Google
 * Fonts URL. `null` when the plugin runs with `theme: false`. Read once per request (React
 * `cache`), never from Next's data cache, so a save is visible on the next request. The plugin
 * clears Next's page cache after each theme save.
 */
export const loadTheme = cache(async (payload: Payload): Promise<LoadedTheme | null> => {
  const config = themeConfigOf(payload)
  if (!config) return null
  const data = (await payload.findGlobal({ slug: config.slug as never, depth: 0 })) as ThemeData
  return { data, ...themeOutput(data, { darkSelector: config.darkSelector }) }
})

export type ThemeStyleProps = {
  /**
   * The Payload instance, or the promise from `getPayload({ config })`. Pass the promise under
   * Cache Components: then the connection is made inside the component's `<Suspense>` boundary.
   */
  payload: Payload | Promise<Payload>
  /** Load the theme's Google Fonts (`<link>` tags). Default `true`. `false` when you host fonts yourself. */
  fonts?: boolean
  /**
   * Reload the theme in the browser when the theme global is saved (in another tab) or the page
   * becomes visible. For the builder canvas. Default `false`.
   */
  live?: boolean
}

/**
 * The theme for the `<head>`: a `<style>` tag with the theme variables, and the Google Fonts rules
 * (theme/fontFaces.ts).
 * Put it in the site's root layout and in the canvas layout (with `live`). Renders nothing with
 * `theme: false`.
 *
 * The database read sits in its own `<Suspense>` boundary (fallback: nothing), so a route with
 * Next's Cache Components (`cacheComponents: true`) does not fail on it. To keep the theme in the
 * static shell, render it inside your own `'use cache'` component (see the docs' "Cache
 * Components").
 */
export function ThemeStyle(props: ThemeStyleProps) {
  return (
    <Suspense fallback={null}>
      <ThemeTags {...props} />
    </Suspense>
  )
}

/** The tags of `ThemeStyle`, after the read. */
export async function ThemeTags({ payload: payloadOrPromise, fonts = true, live = false }: ThemeStyleProps) {
  const payload = await payloadOrPromise
  const theme = await loadTheme(payload)
  const config = themeConfigOf(payload)
  if (!theme || !config) return null
  const fontsHref = fonts ? theme.fontsHref : null
  // The font rules in the page, so no request to another site holds back the first paint. The live
  // canvas keeps the link, which `ThemeLive` replaces when the theme changes.
  const faces = fontsHref && !live ? await googleFontFaces(payload, fontsHref) : null
  return (
    <>
      {/* React manages tags with `precedence` itself (in the head, outside hydration). The href
          holds a hash of the CSS, so a new theme renders a new tag. */}
      {theme.css ? (
        <style href={themeStyleHref(theme.css)} precedence={THEME_PRECEDENCE}>
          {theme.css}
        </style>
      ) : null}
      {fontsHref ? <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" /> : null}
      {faces ? (
        <style href={themeStyleHref(faces)} precedence={THEME_PRECEDENCE}>
          {faces}
        </style>
      ) : fontsHref ? (
        <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="stylesheet" href={fontsHref} precedence={THEME_PRECEDENCE} />
        </>
      ) : null}
      {live ? <ThemeLive endpoint={config.endpoint} fonts={fonts} /> : null}
    </>
  )
}
