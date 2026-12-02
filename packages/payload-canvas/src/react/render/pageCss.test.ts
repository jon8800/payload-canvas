// One stylesheet per page (QA M9): a footer's base class must not beat a page's `md:` class.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Payload } from 'payload'
import { SITE_CSS_KEY } from '../../plugin'
import { defaultBlocks, sectionRefBlock } from '../../blocks'
import { SAVED_SECTIONS_CONFIG_KEY } from '../../blocks/builtins/sectionRef'
import type { Layout } from '../../core'
import { compilePageCss } from '../server'

const here = path.dirname(fileURLToPath(import.meta.url))
const starter = path.resolve(here, '../../../../../apps/starter')
const entry = path.join(starter, 'src/app/(frontend)/globals.css')
// The starter's entry uses the typography plugin, so the compile needs it in the plugins map.
const plugins = { '@tailwindcss/typography': createRequire(path.join(starter, 'package.json'))('@tailwindcss/typography') as unknown }
const blocks = defaultBlocks()

const fake = (custom: Record<string, unknown>) => ({ config: { custom }, logger: { error() {} } }) as unknown as Payload
const layoutWith = (className: string): Layout => ({ version: 1, blocks: [{ id: className, type: 'text', props: { text: 'x' }, className }] })

describe('compilePageCss', () => {
  it('compiles the classes of every layout once, variants after base classes', async () => {
    const payload = fake({ [SITE_CSS_KEY]: { css: { entry, plugins }, blocks } })
    const page = { layout: layoutWith('md:text-xl'), css: '.page{}' }
    const footer = { layout: layoutWith('text-lg'), css: '.footer{}' }
    const css = await compilePageCss(payload, [null, page, footer])
    assert.ok(css)
    const base = css.indexOf('.text-lg')
    const variant = css.indexOf('.md\\:text-xl')
    assert.ok(base !== -1 && variant !== -1, 'both classes compiled')
    assert.ok(variant > base, '`md:text-xl` comes after `text-lg`, so it wins at md and up')
    assert.equal((css.match(/\.text-lg:where\(\.builder-css\)\s*\{/g) ?? []).length, 1, 'no duplicate rules, scoped to block elements')
  })
  it('falls back to the stored CSS without the plugin config', async () => {
    const css = await compilePageCss(fake({}), [{ layout: layoutWith('p-4'), css: '.a{}' }, { layout: layoutWith('p-2'), css: '.b{}' }])
    assert.equal(css, '.a{}\n.b{}')
  })
  it('returns null when no layout has classes', async () => {
    assert.equal(await compilePageCss(fake({ [SITE_CSS_KEY]: { css: { entry, plugins }, blocks } }), [null, undefined]), null)
  })
  it('compiles the classes inside the saved sections a layout shows, nested ones too', async () => {
    // Section 1 holds `mt-auto` and a ref to section 2, which holds `tracking-wide`.
    const saved: Record<number, Record<string, unknown>> = {
      1: { id: 1, blocks: [{ id: 'a', type: 'text', props: { text: 'x' }, className: 'm-0 mt-auto' }, { id: 'n', type: 'sectionRef', props: { section: 2 } }] },
      2: { id: 2, blocks: [{ id: 'b', type: 'text', props: { text: 'y' }, className: 'tracking-wide' }] },
    }
    const finds: unknown[] = []
    const payload = {
      config: { custom: { [SITE_CSS_KEY]: { css: { entry, plugins }, blocks: [...blocks, sectionRefBlock()] }, [SAVED_SECTIONS_CONFIG_KEY]: { slug: 'builder-sections' } } },
      logger: { error() {} },
      find: async (args: { collection: string; where: { id: { in: number[] } } }) => {
        finds.push(args.collection)
        return { docs: args.where.id.in.map((id) => saved[id]).filter(Boolean) }
      },
    } as unknown as Payload
    const page: Layout = { version: 1, blocks: [{ id: 'p', type: 'text', props: { text: 'z' }, className: 'm-0' }, { id: 'r', type: 'sectionRef', props: { section: 1 } }] }
    const css = (await compilePageCss(payload, [{ layout: page }])) ?? ''
    assert.match(css, /\.mt-auto:where\(\.builder-css\)/, 'the saved section class is compiled')
    assert.match(css, /\.tracking-wide:where\(\.builder-css\)/, 'the nested saved section class is compiled')
    assert.ok(css.indexOf('.mt-auto') > css.indexOf('.m-0'), '`mt-auto` comes after `m-0`, so it wins')
    assert.deepEqual(finds, ['builder-sections', 'builder-sections'], 'one find per level of nesting')
  })
})
