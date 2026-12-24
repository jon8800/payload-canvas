// `payload-canvas init`: what to write in an existing Payload app. Only makes the plan (no writes),
// so `--dry-run` and the tests see exactly what a run would do. It never replaces a file: it adds
// new ones, edits the Payload config and the site's layout, and prints what it cannot do itself.

import path from 'node:path'

import { appFolderOf, hasCollection, hasPackage, payloadConfigOf, siteGroupsOf, tailwindEntryOf, type App } from './app'
import { addImport, addToConfigArray, addToHead } from './source'
import { blockComponents, canvasClient, formComponents, formLoader, formPluginCall } from './formTemplates'
import { canvasActions, canvasLayout, canvasPage, pageRoute, pagesCollection, pluginCall, POSTCSS_CONFIG, siteLayout, STYLES } from './templates'

export type Change = { file: string; content: string; edit: boolean; about: string }
export type Manual = { title: string; text: string }
export type InitPlan = { changes: Change[]; manual: Manual[]; packages: string[] }

export type InitOptions = {
  /** The collection the builder edits. Default "pages"; made when the app does not have it. */
  collection?: string
  /** The route group of the site, for an app with several. */
  site?: string
  /** Forms on pages, with Payload's form-builder plugin. */
  forms?: boolean
}

const TAILWIND_PACKAGES = ['tailwindcss', '@tailwindcss/postcss', 'postcss']

/** An import path from one app file to another, without its extension. */
function relativeImport(from: string, to: string): string {
  const relative = path.posix.relative(path.posix.dirname(from), to)
  return relative.startsWith('.') ? relative : `./${relative}`
}

const pascal = (slug: string) => slug.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, _sep: string, char: string) => char.toUpperCase())

export const FORM_PLUGIN = '@payloadcms/plugin-form-builder'
/** The app calls the form plugin already: its forms join the builder, and its options stay. */
export const hasFormPlugin = (app: App): boolean => app.files.some((file) => /\.(ts|js|mjs)$/.test(file) && /\bformBuilderPlugin\s*\(/.test(app.read(file)))

export function planInit(app: App, options: InitOptions = {}): InitPlan {
  const collection = options.collection ?? 'pages'
  if (!/^[a-z][a-z0-9-]*$/i.test(collection)) throw new Error(`"${collection}" is not a collection slug.`)
  if (!hasPackage(app, 'payload') || !hasPackage(app, 'next')) throw new Error('This is not a Payload app: package.json has no "payload" and "next". To start a new site, run: npx create-payload-canvas')
  const configFile = payloadConfigOf(app)
  if (!configFile) throw new Error('No payload.config.ts found.')
  const appFolder = appFolderOf(app)
  if (!appFolder) throw new Error('No App Router folder found (src/app or app).')
  if (app.files.some((file) => new RegExp(`^${appFolder}/layout\\.(tsx|jsx|js)$`).test(file))) {
    throw new Error(
      `${appFolder}/layout.tsx is the layout of the whole app. The builder's canvas needs a root layout of its own, without your header and footer. ` +
        `Move your site into a route group first: put ${appFolder}/layout.tsx and your pages into ${appFolder}/(frontend). The addresses stay the same. Then run this again.`,
    )
  }
  const config = app.read(configFile)
  if (config.includes('websiteBuilder(')) throw new Error('The Payload config has websiteBuilder() already. Run "npx payload-canvas doctor" to check the setup.')

  const groups = siteGroupsOf(app, appFolder)
  const group = options.site ? `(${options.site.replace(/[()]/g, '')})` : groups.includes('(frontend)') ? '(frontend)' : (groups[0] ?? '(frontend)')
  if (options.site && !groups.includes(group)) throw new Error(`There is no ${appFolder}/${group} with a layout. Found: ${groups.join(', ') || 'none'}.`)
  if (!options.site && groups.length > 1 && !groups.includes('(frontend)')) throw new Error(`Which route group is the site? Pass --site with one of: ${groups.join(', ')}.`)
  const site = `${appFolder}/${group}`

  const changes: Change[] = []
  const manual: Manual[] = []
  const create = (file: string, content: string, about: string) => {
    if (app.files.includes(file)) manual.push({ title: `${file} exists already`, text: `It stays as it is. ${about}. It would hold:\n\n${content}` })
    else changes.push({ file, content, edit: false, about })
  }

  // 1. Tailwind: the site's entry CSS, or a new one.
  const existingCss = tailwindEntryOf(app)
  const css = existingCss ?? `${site}/globals.css`
  if (!existingCss) create(css, STYLES, 'Tailwind and the default theme values')
  const postcss = app.files.find((file) => /^postcss\.config\.(m?js|cjs|ts)$/.test(file))
  if (!postcss) create('postcss.config.mjs', POSTCSS_CONFIG, 'Runs Tailwind')
  else if (!app.read(postcss).includes('@tailwindcss/postcss')) manual.push({ title: `Add Tailwind to ${postcss}`, text: "plugins: { '@tailwindcss/postcss': {} }" })

  // 2. The collection.
  const isNew = !hasCollection(app, collection)
  const name = pascal(collection)
  const collectionFile = `${path.posix.dirname(configFile) === '.' ? '' : `${path.posix.dirname(configFile)}/`}collections/${name}.ts`
  if (isNew) create(collectionFile, pagesCollection(collection, name), 'A collection with drafts: a title and a slug')

  // 3. The Payload config: the collection and the plugin, last in `plugins`.
  let next: string | null = config
  if (isNew) next = addToConfigArray(next, 'collections', name)
  const forms = options.forms === true
  const ownForms = hasFormPlugin(app)
  if (forms && !ownForms && (hasCollection(app, 'forms') || hasCollection(app, 'form-submissions'))) {
    throw new Error("The app has a forms collection of its own, which the form plugin's would clash with. Run this again with --no-forms.")
  }
  const calls = [...(forms && !ownForms ? [formPluginCall()] : []), pluginCall({ collection, css, media: hasCollection(app, 'media'), forms })]
  for (const call of calls) if (next) next = addToConfigArray(next, 'plugins', call)
  const imports = [
    `import { defaultBlocks, ${forms && !ownForms ? 'formSubmissionConditions, ' : ''}websiteBuilder } from 'payload-canvas'`,
    ...(forms ? ["import { formBlocks } from 'payload-canvas/forms'"] : []),
    ...(forms && !ownForms ? [`import { formBuilderPlugin } from '${FORM_PLUGIN}'`] : []),
    ...(isNew ? [`import { ${name} } from '${relativeImport(configFile, collectionFile.replace(/\.ts$/, ''))}'`] : []),
  ]
  if (next) changes.push({ file: configFile, content: imports.reduce(addImport, next), edit: true, about: `Adds the plugin${isNew ? `, the ${collection} collection` : ''}${forms ? (ownForms ? ' and your forms' : ' and the forms plugin') : ''}` })
  else manual.push({ title: `Add the plugin to ${configFile}`, text: `${imports.join('\n')}\n\n${isNew ? `collections: [..., ${name}],\n` : ''}plugins: [\n  // your other plugins first\n${calls.join(',\n').replace(/^/gm, '  ')},\n]` })

  // 4. The canvas: a route of its own that the editor shows in an iframe.
  const canvas = `${appFolder}/(builder-canvas)`
  const parts = `${appFolder.replace(/app$/, '')}components/builder`
  const componentsFor = (file: string) => (forms ? relativeImport(file, `${parts}/components`) : undefined)
  if (forms) {
    create(`${parts}/forms.tsx`, formComponents(), 'How forms look. Yours to change')
    create(`${parts}/forms-lazy.ts`, formLoader(), 'Loads the form code only on pages with a form')
    create(`${parts}/components.ts`, blockComponents(), 'The components of your own blocks, for the pages and the canvas')
    create(`${canvas}/builder-canvas/canvas-client.tsx`, canvasClient(componentsFor(`${canvas}/builder-canvas/canvas-client.tsx`)!), 'The canvas with your components')
  }
  create(`${canvas}/layout.tsx`, canvasLayout(relativeImport(`${canvas}/layout.tsx`, css)), "The canvas's root layout: your CSS, no header or footer")
  create(`${canvas}/builder-canvas/page.tsx`, canvasPage(forms), 'The page the editor shows in its canvas')
  create(`${canvas}/builder-canvas/actions.ts${forms ? 'x' : ''}`, canvasActions(componentsFor(`${canvas}/builder-canvas/actions.tsx`)), 'Renders blocks that load data for the canvas')

  // 5. The site: the theme in the layout, and a route for the pages.
  const layoutFile = app.files.find((file) => new RegExp(`^${site.replace(/[()]/g, '\\$&')}/layout\\.(tsx|jsx|js)$`).test(file))
  if (!layoutFile) create(`${site}/layout.tsx`, siteLayout(relativeImport(`${site}/layout.tsx`, css)), "The site's root layout with the theme")
  else {
    const layout = app.read(layoutFile)
    const head = '<BuilderHead payload={getPayload({ config })} />'
    let edited = addToHead(layout, head)
    if (edited) {
      // The blank template's welcome page: its global styles would restyle every page. The page imports them itself.
      if (layout.includes('Payload Blank Template')) edited = edited.replace(/^import '\.\/styles\.css'\r?\n/m, '')
      if (!existingCss) edited = addImport(edited, `import '${relativeImport(layoutFile, css)}'`)
      if (!/import\s*\{[^}]*\bgetPayload\b[^}]*\}\s*from\s*['"]payload['"]/.test(edited)) edited = addImport(edited, "import { getPayload } from 'payload'")
      if (!/import\s+config\s+from/.test(edited)) edited = addImport(edited, "import config from '@payload-config'")
      edited = addImport(edited, "import { BuilderHead } from 'payload-canvas/react/server'")
      changes.push({ file: layoutFile, content: edited, edit: true, about: 'Loads the theme and the shared classes' })
    } else manual.push({ title: `Add the theme to ${layoutFile}`, text: `In the <head>, after your CSS:\n${head}` })
  }
  const route = app.files.find((file) => new RegExp(`^${site.replace(/[()]/g, '\\$&')}/\\[(\\.\\.\\.)?[^/]+\\]/page\\.(tsx|jsx|js)$`).test(file))
  const routeContent = pageRoute(collection, componentsFor(route ?? `${site}/[slug]/page.tsx`))
  if (route) manual.push({ title: `Show the builder's layout in ${route}`, text: `Your site has a route for pages already. Render the document with <BuilderPage>, for example:\n\n${routeContent}` })
  else create(`${site}/[slug]/page.tsx`, routeContent, `Shows a page of the ${collection} collection`)

  // 6. What only the developer can decide.
  const nextConfig = app.files.find((file) => /^next\.config\.(ts|mjs|js)$/.test(file))
  if (nextConfig && /output:\s*['"]standalone['"]/.test(app.read(nextConfig)) && !app.read(nextConfig).includes('outputFileTracingIncludes')) {
    manual.push({ title: `List the CSS files in ${nextConfig}`, text: 'With `output: \'standalone\'`, Next leaves out files that are only read at run time. See "Standalone output" in docs/guide/install.md.' })
  }

  const packages = [...TAILWIND_PACKAGES, ...(forms ? [FORM_PLUGIN] : [])].filter((item) => !hasPackage(app, item))
  return { changes, manual, packages: hasPackage(app, 'payload-canvas') ? packages : ['payload-canvas', ...packages] }
}
