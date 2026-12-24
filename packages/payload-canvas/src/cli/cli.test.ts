import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { App } from './app'
import { diagnose } from './doctor'
import { planInit, type InitPlan } from './init'
import { addImport, addToConfigArray, addToHead } from './source'

const CONFIG = `import path from 'path'
import { buildConfig } from 'payload'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'

export default buildConfig({
  admin: { user: Users.slug, components: { plugins: [] } },
  collections: [Users, Media],
  // plugins: [commentedOut()],
  secret: process.env.PAYLOAD_SECRET || 'a ] in a string',
  sharp,
  plugins: [],
})
`
const LAYOUT = `import React from 'react'
import './styles.css'

export const metadata = { title: 'Payload Blank Template' }

export default async function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main>{props.children}</main>
      </body>
    </html>
  )
}
`
const BLANK: Record<string, string> = {
  'next.config.ts': 'export default {}',
  'src/app/(frontend)/layout.tsx': LAYOUT,
  'src/app/(frontend)/page.tsx': "import './styles.css'",
  'src/app/(frontend)/styles.css': '.home {}',
  'src/app/(payload)/admin/importMap.js': 'export const importMap = {}',
  'src/app/(payload)/layout.tsx': 'export default 1',
  'src/collections/Media.ts': "export const Media = { slug: 'media', upload: true }",
  'src/collections/Users.ts': "export const Users = { slug: 'users' }",
  'src/payload.config.ts': CONFIG,
}
const appOf = (files: Record<string, string>, packages: string[] = ['payload', 'next']): App => ({
  root: 'Z:/none',
  packageJson: { dependencies: Object.fromEntries(packages.map((name) => [name, '1'])) },
  files: Object.keys(files).toSorted(),
  read: (file) => files[file]!,
})
const contentOf = (plan: InitPlan, file: string) => plan.changes.find((change) => change.file === file)?.content ?? ''
const applied = (files: Record<string, string>, plan: InitPlan) => ({ ...files, ...Object.fromEntries(plan.changes.map((change) => [change.file, change.content])) })

/** The config array `body` with one more plugin. */
const add = (body: string) => addToConfigArray(`buildConfig({\n  plugins: [${body}],\n})`, 'plugins', 'two({\n  a: 1,\n})')

describe('source edits', () => {
  it('adds to an array of the config, not to a nested or commented one', () => {
    const next = addToConfigArray(CONFIG, 'plugins', 'one()')!
    assert.match(next, /components: \{ plugins: \[\] \}/)
    assert.match(next, /\/\/ plugins: \[commentedOut\(\)\],/)
    assert.match(next, /sharp,\n {2}plugins: \[one\(\)\],/)
    assert.match(addToConfigArray(CONFIG, 'collections', 'Pages')!, /collections: \[Users, Media, Pages\],/)
  })
  it('keeps the comma right after code, a trailing comma and a comment', () => {
    assert.equal(add('\n    one(),\n  '), 'buildConfig({\n  plugins: [\n    one(),\n    two({\n      a: 1,\n    }),\n  ],\n})')
    assert.equal(add('\n    one()\n  '), 'buildConfig({\n  plugins: [\n    one(),\n    two({\n      a: 1,\n    }),\n  ],\n})')
    assert.match(add('\n    one(), // last\n  ')!, /one\(\), \/\/ last\n {4}two\(/)
    assert.match(add('\n    one() // last\n  ')!, /one\(\), \/\/ last\n {4}two\(/)
  })
  it('makes a missing array, and gives up on a value it cannot read', () => {
    assert.match(addToConfigArray('export default buildConfig({\n  secret: 1,\n})', 'plugins', 'one()')!, /buildConfig\(\{\n {2}plugins: \[one\(\)\],\n {2}secret: 1/)
    assert.equal(addToConfigArray('buildConfig({ plugins })', 'plugins', 'one()'), null, 'a second key before the shorthand would do nothing')
    assert.equal(addToConfigArray('buildConfig({ plugins: makePlugins() })', 'plugins', 'one()'), null)
    assert.equal(addToConfigArray('export default config', 'plugins', 'one()'), null)
  })
  it('adds an import after the last one, once, and after a directive', () => {
    const line = "import { x } from 'x'"
    assert.match(addImport(CONFIG, line), /from '.\/collections\/Media'\nimport \{ x \} from 'x'\n\nexport default/)
    assert.equal(addImport(`${line}\n`, line), `${line}\n`)
    assert.equal(addImport("'use client'\nfoo()", line), `'use client'\n${line}\nfoo()`)
  })
  it('puts an element into the head, or makes one', () => {
    assert.equal(addToHead('<html>\n  <head>\n    <A />\n  </head>\n</html>', '<B />'), '<html>\n  <head>\n    <A />\n    <B />\n  </head>\n</html>')
    assert.equal(addToHead('<html>\n  <body>', '<B />'), '<html>\n  <head>\n    <B />\n  </head>\n  <body>')
    assert.equal(addToHead('return children', '<B />'), null)
  })
})

describe('init', () => {
  it('sets up the blank template with nothing left to do by hand', () => {
    const plan = planInit(appOf(BLANK))
    assert.deepEqual(plan.manual, [])
    assert.deepEqual(plan.packages, ['payload-canvas', 'tailwindcss', '@tailwindcss/postcss', 'postcss'])
    const config = contentOf(plan, 'src/payload.config.ts')
    assert.match(config, /collections: \[Users, Media, Pages\]/)
    assert.match(config, /import \{ Pages \} from '\.\/collections\/Pages'/)
    assert.match(config, /entry: 'src\/app\/\(frontend\)\/globals\.css'/)
    const layout = contentOf(plan, 'src/app/(frontend)/layout.tsx')
    assert.match(layout, /<head>\n\s+<BuilderHead/)
    assert.ok(layout.includes("import './globals.css'") && !layout.includes('./styles.css'))
    assert.match(contentOf(plan, 'src/app/(builder-canvas)/layout.tsx'), /import '\.\.\/\(frontend\)\/globals\.css'/)
  })
  it('passes the doctor afterwards, once the import map is generated', () => {
    const files = applied(BLANK, planInit(appOf(BLANK)))
    files['src/app/(payload)/admin/importMap.js'] = "import x from 'payload-canvas/client'"
    assert.deepEqual(diagnose(appOf(files, ['payload', 'next', 'payload-canvas'])), [])
  })
  it('uses the Tailwind entry and the collection the app has', () => {
    const files = { ...BLANK, 'src/styles/site.css': "@import 'tailwindcss';", 'src/collections/Posts.ts': "export const Posts = { slug: 'posts' }" }
    const plan = planInit(appOf(files), { collection: 'posts' })
    assert.ok(!plan.changes.some((change) => change.file.endsWith('globals.css') || change.file.endsWith('Posts.ts')))
    assert.match(contentOf(plan, 'src/payload.config.ts'), /collections: \{ posts: \{ url/)
    assert.match(contentOf(plan, 'src/payload.config.ts'), /collections: \[Users, Media\]/)
    assert.match(contentOf(plan, 'src/app/(builder-canvas)/layout.tsx'), /import '\.\.\/\.\.\/styles\/site\.css'/)
  })
  it('never replaces a file or a route: it says what to do', () => {
    const files = { ...BLANK, 'src/app/(frontend)/[...slug]/page.tsx': 'mine', 'postcss.config.mjs': 'export default {}' }
    const plan = planInit(appOf(files))
    assert.ok(plan.changes.every((change) => change.edit || !(change.file in files)))
    assert.deepEqual(plan.manual.map((item) => item.title), ['Add Tailwind to postcss.config.mjs', "Show the builder's layout in src/app/(frontend)/[...slug]/page.tsx"])
  })
  it('sets up forms on pages: the plugin first, the components on the site and the canvas', () => {
    const plan = planInit(appOf(BLANK), { forms: true })
    assert.deepEqual(plan.manual, [])
    assert.ok(plan.packages.includes('@payloadcms/plugin-form-builder'))
    const config = contentOf(plan, 'src/payload.config.ts')
    assert.ok(config.indexOf('formBuilderPlugin({') > 0 && config.indexOf('formBuilderPlugin({') < config.indexOf('websiteBuilder({'))
    assert.match(config, /blocks: \[\.\.\.defaultBlocks\(.*\), \.\.\.formBlocks\(\)\],/)
    assert.match(config, /forms: true/)
    assert.match(contentOf(plan, 'src/app/(frontend)/[slug]/page.tsx'), /from '\.\.\/\.\.\/\.\.\/components\/builder\/components'[\s\S]*components=\{blockComponents\}/)
    assert.match(contentOf(plan, 'src/app/(builder-canvas)/builder-canvas/page.tsx'), /<CanvasClient server/)
    assert.ok(plan.changes.some((change) => change.file === 'src/app/(builder-canvas)/builder-canvas/actions.tsx'))
    const files = applied(BLANK, plan)
    files['src/app/(payload)/admin/importMap.js'] = "import x from 'payload-canvas/client'"
    assert.deepEqual(diagnose(appOf(files, ['payload', 'next', 'payload-canvas'])), [])
  })
  it('uses the form plugin the app has, and refuses other forms', () => {
    const plugin = { ...BLANK, 'src/payload.config.ts': CONFIG.replace('  plugins: [],', '  plugins: [formBuilderPlugin({})],') }
    const config = contentOf(planInit(appOf(plugin), { forms: true }), 'src/payload.config.ts')
    assert.equal(config.match(/formBuilderPlugin\(/g)?.length, 1)
    assert.match(config, /forms: true/)
    const own = { ...BLANK, 'src/collections/Forms.ts': "export const Forms = { slug: 'forms' }" }
    assert.throws(() => planInit(appOf(own), { forms: true }), /--no-forms/)
  })
  it('stops with a reason when it cannot work', () => {
    assert.throws(() => planInit(appOf(BLANK, ['next'])), /not a Payload app/)
    assert.throws(() => planInit(appOf({ ...BLANK, 'src/app/layout.tsx': '' })), /Move your site into a route group first/)
    assert.throws(() => planInit(appOf({ ...BLANK, 'src/payload.config.ts': 'websiteBuilder({})' })), /already/)
    assert.throws(() => planInit(appOf(BLANK), { collection: "x'; y" }), /not a collection slug/)
  })
})

describe('doctor', () => {
  const setup = applied(BLANK, planInit(appOf(BLANK)))
  setup['src/app/(payload)/admin/importMap.js'] = "import x from 'payload-canvas/client'"
  const problems = (files: Record<string, string>) => diagnose(appOf(files, ['payload', 'next', 'payload-canvas'])).map((finding) => finding.problem)
  it('finds a site without the shared classes, also when the canvas has them', () => {
    const layout = setup['src/app/(frontend)/layout.tsx']!.replace(/<BuilderHead[^/]*\/>/, '<ThemeStyle payload={payload} />')
    assert.match(problems({ ...setup, 'src/app/(frontend)/layout.tsx': layout }).join(), /shared classes/)
  })
  it('finds a page route that shows drafts to visitors', () => {
    const route = "await payload.find({ collection: 'pages', where: { slug: { equals: slug } } }); return <RenderLayout layout={layout} />"
    assert.match(problems({ ...setup, 'src/app/(frontend)/[slug]/page.tsx': route }).join(), /never published/)
  })
  it('finds a missing canvas, a wrong address, a stale import map and standalone output', () => {
    const { 'src/app/(builder-canvas)/builder-canvas/page.tsx': page, ...without } = setup
    assert.match(problems(without).join(), /empty canvas/)
    assert.match(problems({ ...without, 'src/app/(builder-canvas)/other/page.tsx': page! }).join(), /should be at \/builder-canvas/)
    assert.match(problems({ ...setup, 'src/app/(payload)/admin/importMap.js': '' }).join(), /import map/)
    assert.match(problems({ ...setup, 'next.config.ts': "export default { output: 'standalone' }" }).join(), /standalone/)
  })
  it('warns when the 404 page stops static pages', () => {
    assert.match(problems({ ...setup, 'src/app/(frontend)/not-found.tsx': 'await headers()' }).join(), /reads the request/)
  })
})
