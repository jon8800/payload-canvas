import localFont from 'next/font/local'

/**
 * The text font until the theme names another one. Not preloaded (as `geist/font/sans` does): with a
 * theme font it is never shown, and a preload makes every visitor download it. globals.css names the
 * family "GeistSans", which is the name of this constant.
 */
export const GeistSans = localFont({
  src: '../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2',
  variable: '--font-geist-sans',
  weight: '100 900',
  preload: false,
})

/**
 * The code font. As in `geist/font/mono`, but not preloaded: few pages show code, and a preload
 * makes every page download it. The browser loads it when text uses it. globals.css names the
 * family "GeistMono", which is the name of this constant.
 */
export const GeistMono = localFont({
  src: '../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2',
  variable: '--font-geist-mono',
  weight: '100 900',
  adjustFontFallback: false,
  preload: false,
})
