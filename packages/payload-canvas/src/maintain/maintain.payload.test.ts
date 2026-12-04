// The stored-layout maintenance through the real Payload Local API (memory database): the block
// upgrades over documents, drafts, old versions and saved sections, the CSS compiled again after a
// direct database change, dry runs, and the CLI commands the plugin adds to `config.bin`.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildConfig, getPayload, type CollectionConfig, type Payload } from 'payload'

import type { Block, BlockDefinition, Layout } from '../core/types'
import { memoryAdapter } from '../plugin/memoryAdapter.test-data'
import { websiteBuilder, withMaintenanceCommands } from '../plugin'
import { parseMaintenanceArgs } from './cli'
import { CSS_COMMAND, UPGRADE_COMMAND } from './commands'
import { formatStoredLayoutsReport, recompileStoredCss, upgradeStoredLayouts } from './index'

const here = path.dirname(fileURLToPath(import.meta.url))
// Written at test time inside the package, so `@import "tailwindcss"` resolves.
const dir = path.join(here, '../../node_modules/.cache/payload-canvas-maintain-test')

const all = { read: () => true, create: () => true, update: () => true, delete: () => true }
const pages: CollectionConfig = { slug: 'pages', versions: { drafts: true }, access: all, fields: [{ name: 'title', type: 'text' }] }
/** Versions without drafts: its versions have no `latest` field. */
const posts: CollectionConfig = { slug: 'posts', versions: true, access: all, fields: [{ name: 'title', type: 'text' }] }

/** A button whose old `arrow: true` is now `icon: 'arrowRight'` with a gap between label and icon. */
const button: BlockDefinition = {
  type: 'button',
  label: 'Button',
  fields: [
    { name: 'label', type: 'text' },
    { name: 'arrow', type: 'checkbox' },
    { name: 'icon', type: 'text' },
  ],
  upgrade: (block) => {
    if (block.props?.arrow !== true) return block
    return { ...block, className: [block.className, 'gap-2'].filter(Boolean).join(' '), props: { ...block.props, arrow: null, icon: 'arrowRight' } }
  },
}
const stack: BlockDefinition = { type: 'stack', label: 'Stack', fields: [], slots: { children: {} } }

const oldButton = (id: string, className = 'p-4'): Block => ({ id, type: 'button', className, props: { label: 'Go', arrow: true } })
const layoutWith = (...blocks: Block[]): Layout => ({ version: 1, blocks: [{ id: 'root', type: 'stack', slots: { children: blocks } }] })
const firstButton = (layout: unknown) => ((layout as Layout).blocks[0].slots?.children ?? [])[0]

let payload: Payload
let db: ReturnType<typeof memoryAdapter>

before(async () => {
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'entry.css'), '@import "tailwindcss";\n')
  db = memoryAdapter()
  const config = await buildConfig({
    secret: 'test-secret-not-used-anywhere',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: db.adapter,
    bin: [{ key: 'app:seed', scriptPath: '/app/seed.ts' }],
    collections: [{ slug: 'users', auth: true, fields: [] }, pages, posts],
    plugins: [websiteBuilder({ collections: { pages: {}, posts: {} }, blocks: [stack, button], css: { entry: path.join(dir, 'entry.css') }, theme: false })],
  })
  payload = await getPayload({ config })
})

describe('upgradeStoredLayouts and recompileStoredCss', { concurrency: false, timeout: 60_000 }, () => {
  let pageId: number
  let plainId: number
  let sectionId: number | string

  it('reports what would change in a dry run and writes nothing', async () => {
    // Published with the old shape, then a draft and a newer draft (two versions after the published one).
    const created = await payload.create({ collection: 'pages', data: { title: 'Home', layout: layoutWith(oldButton('b1')), _status: 'published' } as never, overrideAccess: true })
    pageId = created.id as number
    await payload.update({ collection: 'pages', id: pageId, data: { layout: layoutWith(oldButton('b1', 'p-8')) } as never, draft: true, overrideAccess: true })
    await payload.update({ collection: 'pages', id: pageId, data: { title: 'Home draft' } as never, draft: true, overrideAccess: true })
    const plain = await payload.create({ collection: 'pages', data: { title: 'Plain', layout: layoutWith({ id: 'n1', type: 'button', props: { label: 'No arrow' } }), _status: 'published' } as never, overrideAccess: true })
    plainId = plain.id as number
    const section = await payload.create({ collection: 'builder-sections' as never, data: { name: 'Promo', blocks: [oldButton('s1')] } as never, overrideAccess: true })
    sectionId = section.id as number

    const stored = db.stored('pages', pageId)
    const versionsBefore = db.versions('pages')
    const report = await upgradeStoredLayouts(payload)
    assert.equal(report.dryRun, true)
    const pagesPart = report.collections.find((c) => c.collection === 'pages')!
    assert.deepEqual(pagesPart.documents, { found: 2, changed: 1, failed: 0 })
    assert.equal(pagesPart.versions.found, versionsBefore.length)
    assert.equal(pagesPart.versions.changed, versionsBefore.length - versionsBefore.filter((v) => String(v.parent) === String(plainId)).length)
    assert.deepEqual(pagesPart.changes.find((c) => c.version === undefined), { id: pageId, blocks: ['button'], css: true })
    assert.deepEqual(report.collections.find((c) => c.collection === 'builder-sections')?.documents, { found: 1, changed: 1, failed: 0 })
    assert.deepEqual(db.stored('pages', pageId), stored, 'a dry run writes nothing')
    assert.deepEqual(db.versions('pages'), versionsBefore)
    assert.match(formatStoredLayoutsReport(report), /dry run: nothing written[\s\S]*Block types: button/)
  })

  it('upgrades documents, every version and saved sections in place, with new CSS, and keeps status and timestamps', async () => {
    const stored = db.stored('pages', pageId)!
    const plainBefore = db.stored('pages', plainId)
    const versionsBefore = db.versions('pages')
    const report = await upgradeStoredLayouts(payload, { dryRun: false })
    assert.deepEqual(report.errors, [])

    const after = db.stored('pages', pageId)!
    assert.deepEqual(firstButton(after.layout), { id: 'b1', type: 'button', className: 'p-4 gap-2', props: { label: 'Go', arrow: null, icon: 'arrowRight' } })
    const css = after.layoutCss as { hash: string; css: string }
    assert.notEqual(css.hash, (stored.layoutCss as { hash: string }).hash)
    assert.match(css.css, /\.gap-2/)
    assert.deepEqual([after._status, after.updatedAt, after.title], [stored._status, stored.updatedAt, stored.title], 'status, updatedAt and other fields stay')
    assert.deepEqual(db.stored('pages', plainId), plainBefore, 'an unchanged document')

    const versions = db.versions('pages')
    assert.equal(versions.length, versionsBefore.length, 'no new versions')
    for (const [i, version] of versions.entries()) {
      assert.equal(version.updatedAt, versionsBefore[i].updatedAt)
      assert.equal(version.latest, versionsBefore[i].latest)
      if (String(version.parent) !== String(pageId)) continue
      assert.equal((firstButton(version.version.layout) as Block).props?.icon, 'arrowRight')
      assert.equal(version.version.title, versionsBefore[i].version.title, 'the rest of the version stays')
    }
    const draft = versions.find((v) => String(v.parent) === String(pageId) && v.latest)!
    assert.equal((firstButton(draft.version.layout) as Block).className, 'p-8 gap-2')
    assert.match((draft.version.layoutCss as { css: string }).css, /\.p-8/)

    const section = db.stored('builder-sections', sectionId)!
    assert.equal(((section.blocks as Block[])[0].props as Record<string, unknown>).icon, 'arrowRight')
    // The Local API sees the new shape.
    const read = await payload.findByID({ collection: 'pages', id: pageId, depth: 0, overrideAccess: true })
    assert.equal((firstButton(read.layout) as Block).props?.icon, 'arrowRight')

    const again = await upgradeStoredLayouts(payload, { dryRun: false })
    assert.ok(again.collections.every((c) => c.documents.changed === 0 && c.versions.changed === 0), 'a second run changes nothing')
  })

  it('compiles the stored CSS again after a direct database change renamed a class', async () => {
    const stored = db.stored('pages', pageId)!
    const layout = structuredClone(stored.layout) as Layout
    ;(layout.blocks[0].slots!.children[0] as Block).className = 'p-6 gap-2'
    // As an SQL update would: the layout changes, its CSS does not.
    await payload.db.updateOne({ collection: 'pages', id: pageId, data: { layout, updatedAt: null }, returning: false })

    const dry = await recompileStoredCss(payload)
    assert.equal(dry.collections.find((c) => c.collection === 'pages')?.documents.changed, 1)
    assert.doesNotMatch((db.stored('pages', pageId)!.layoutCss as { css: string }).css, /\.p-6/)

    const report = await recompileStoredCss(payload, { dryRun: false })
    const part = report.collections.find((c) => c.collection === 'pages')!
    assert.deepEqual(part.documents, { found: 2, changed: 1, failed: 0 })
    assert.equal(part.versions.changed, 0, 'the latest versions are current')
    const css = (db.stored('pages', pageId)!.layoutCss as { css: string }).css
    assert.match(css, /\.p-6/)
    assert.doesNotMatch(css, /\.p-4/)
    assert.equal(db.stored('pages', pageId)!.updatedAt, stored.updatedAt)
    assert.ok(!report.collections.some((c) => c.collection === 'builder-sections' && c.documents.changed > 0), 'saved sections store no CSS')

    const forced = await recompileStoredCss(payload, { dryRun: false, force: true, versions: 'all' })
    assert.ok(forced.collections.every((c) => c.documents.changed === 0 && c.versions.changed === 0), 'the same CSS is not written again')
  })

  it('refuses a collection that is not a builder collection', async () => {
    await assert.rejects(upgradeStoredLayouts(payload, { collections: ['users'] }), /Not a builder collection: users/)
  })

  it('reads no latest versions of a collection without drafts (only drafts have the latest field)', async () => {
    await payload.create({ collection: 'posts', data: { title: 'Post', layout: layoutWith(oldButton('p1')) } as never, overrideAccess: true })
    const read: string[] = []
    const findVersions = payload.db.findVersions
    payload.db.findVersions = ((args: Parameters<typeof findVersions>[0]) => {
      read.push(args.collection)
      return findVersions.call(payload.db, args)
    }) as typeof findVersions
    try {
      await recompileStoredCss(payload, { dryRun: true, versions: 'latest' })
    } finally {
      payload.db.findVersions = findVersions
    }
    assert.ok(!read.includes('posts'), 'no versions read for a collection without drafts')
    assert.ok(read.includes('pages'), 'a collection with drafts still reads its latest versions')
  })

  it('adds the CLI commands to config.bin and keeps the app’s own commands', () => {
    const bin = payload.config.bin ?? []
    assert.deepEqual(
      bin.map((entry) => entry.key),
      ['app:seed', UPGRADE_COMMAND, CSS_COMMAND],
    )
    for (const entry of bin.slice(1)) assert.ok(existsSync(entry.scriptPath), `${entry.key} points at a file`)
    assert.deepEqual(withMaintenanceCommands([{ key: UPGRADE_COMMAND, scriptPath: '/own.ts' }])?.find((e) => e.key === UPGRADE_COMMAND)?.scriptPath, '/own.ts')
    assert.equal(withMaintenanceCommands(undefined, path.parse(here).root), undefined, 'no package to resolve: no commands')
  })

  it('reads plain words and --flags after the command', () => {
    assert.deepEqual(parseMaintenanceArgs([]), { write: false, force: false })
    assert.deepEqual(parseMaintenanceArgs(['write', '--force', 'collections=pages, posts', 'versions=latest']), {
      write: true,
      force: true,
      collections: ['pages', 'posts'],
      versions: 'latest',
    })
    assert.throws(() => parseMaintenanceArgs(['versions=some']), /use all, latest or none/)
  })
})
