// `payload-canvas doctor`: setup mistakes that give no error of their own. It reads the app's files
// and starts nothing, so it also runs when the app does not.

import fs from 'node:fs'
import path from 'node:path'

import { appFolderOf, hasPackage, payloadConfigOf, tailwindEntryOf, type App } from './app'

export type Finding = { level: 'error' | 'warning'; problem: string; fix: string }

/** Code without comments, so a commented-out line does not count as setup. Strings may keep `//`. */
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

export function diagnose(app: App): Finding[] {
  const findings: Finding[] = []
  const error = (problem: string, fix: string) => findings.push({ level: 'error', problem, fix })
  const warning = (problem: string, fix: string) => findings.push({ level: 'warning', problem, fix })
  const code = app.files.filter((file) => /\.(tsx?|jsx?|mjs)$/.test(file))
  const sources = new Map(code.map((file) => [file, withoutComments(app.read(file))]))
  const using = (pattern: RegExp) => [...sources].filter(([, text]) => pattern.test(text)).map(([file]) => file)

  if (!hasPackage(app, 'payload-canvas')) error('payload-canvas is not in package.json.', 'Install it, or run "npx payload-canvas init".')
  const config = payloadConfigOf(app)
  const configText = config ? sources.get(config)! : ''
  if (!config) error('No payload.config.ts found.', 'Run the command in the folder of your Payload app.')
  else if (using(/\bwebsiteBuilder\s*\(/).length === 0) error(`${config} does not use websiteBuilder().`, 'Run "npx payload-canvas init".')

  // The stylesheet the plugin compiles from.
  const entry = /css:\s*\{[^}]*?entry:\s*['"]([^'"]+)['"]/.exec(configText)?.[1]
  if (entry && !app.files.includes(entry.replace(/^\.\//, ''))) error(`The CSS entry "${entry}" does not exist.`, `Set css.entry in ${config}, relative to the app folder.${tailwindEntryOf(app) ? ` Your Tailwind entry is ${tailwindEntryOf(app)}.` : ''}`)

  // The canvas route.
  const canvas = using(/<BuilderCanvas\b/)
  if (canvas.length === 0) error('No route renders <BuilderCanvas>: the editor opens with an empty canvas.', 'Run "npx payload-canvas init", or add the route from the install guide.')
  else {
    const at = /canvasPath:\s*['"]([^'"]+)['"]/.exec(configText)?.[1] ?? '/builder-canvas'
    const folder = appFolderOf(app)
    const routes = app.files
      .filter((file) => folder && file.startsWith(`${folder}/`) && /\/page\.(tsx|jsx|js)$/.test(file))
      .map((file) => `/${file.slice(folder!.length + 1).split('/').slice(0, -1).filter((part) => !part.startsWith('(')).join('/')}`)
    if (!routes.includes(at)) error(`The canvas should be at ${at}, but no page has that address.`, 'Move the page, or set `canvasPath` to its address.')
  }

  // The site: pages, theme, classes, drafts.
  const renders = using(/<(BuilderPage|RenderLayout)\b/)
  if (renders.length === 0) error('No page of the site renders a layout.', 'Render documents with <BuilderPage> from payload-canvas/react/server.')
  const head = using(/<BuilderHead\b/).length > 0
  const classesOff = /\bclasses:\s*false/.test(configText)
  const themeOff = /\btheme:\s*false/.test(configText)
  const siteUses = (tag: string) => using(new RegExp(`<${tag}\\b`)).some((file) => !file.includes('(builder-canvas)'))
  if (!head && !classesOff && !siteUses('ClassesStyle') && !siteUses('ClassesTags')) {
    error('The site does not load the shared classes: they show in the editor and not on the site.', 'Put <BuilderHead payload={…} /> into the <head> of the site layout.')
  }
  if (!head && !themeOff && !siteUses('ThemeStyle') && !siteUses('ThemeTags')) error('The site does not load the theme: changes in admin > Theme do not show.', 'Put <BuilderHead payload={…} /> into the <head> of the site layout.')
  for (const file of using(/<RenderLayout\b/)) {
    const text = sources.get(file)!
    const finds = /payload\.find\s*\(/.test(text)
    if (finds && !/_status|overrideAccess:\s*false/.test(text)) error(`${file} may show pages that were never published.`, "Payload's Local API skips access rules. Load the page with loadPage(), or add `_status: { equals: 'published' }` for visitors.")
  }

  // Static pages.
  for (const file of code.filter((item) => /(^|\/)not-found\.(tsx|jsx|js)$/.test(item) && !item.includes('(payload)'))) {
    if (/\b(headers|cookies|draftMode)\s*\(\s*\)/.test(sources.get(file)!)) warning(`${file} reads the request.`, 'Next renders it with every page, so no page can be static. Read the request in the browser, or in a server action it calls.')
  }

  // Generated and installed files.
  const importMap = app.files.find((file) => file.endsWith('/admin/importMap.js'))
  if (importMap && config && !app.read(importMap).includes('payload-canvas/')) error('The admin import map has no builder components: the builder does not open.', 'Run "payload generate:importmap".')
  const nextConfig = app.files.find((file) => /^next\.config\.(ts|mjs|js)$/.test(file))
  if (nextConfig && /output:\s*['"]standalone['"]/.test(sources.get(nextConfig)!) && !sources.get(nextConfig)!.includes('outputFileTracingIncludes')) {
    error(`${nextConfig} makes standalone output without the CSS files: saving a page fails in production.`, 'Add `outputFileTracingIncludes`. See "Standalone output" in docs/guide/install.md.')
  }
  const copies = duplicateCopies(app.root, ['payload', '@payloadcms/ui', 'react'])
  for (const name of copies) error(`payload-canvas and the app load different copies of ${name}: hooks and the editor break.`, `Install one version of ${name}, then install again.`)

  return findings
}

/** The real folder of the package that a file in `from` would import, or null. */
function resolveFolder(from: string, name: string): string | null {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name)
    if (fs.existsSync(candidate)) return fs.realpathSync(candidate)
    if (path.dirname(folder) === folder) return null
  }
}

/** Packages that payload-canvas would load from another folder than the app. */
function duplicateCopies(root: string, names: string[]): string[] {
  const own = resolveFolder(root, 'payload-canvas')
  if (!own) return []
  return names.filter((name) => {
    const app = resolveFolder(root, name)
    const plugin = resolveFolder(own, name)
    return app !== null && plugin !== null && app !== plugin
  })
}
