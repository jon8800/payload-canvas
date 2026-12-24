import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { withoutBoundRequired } from '../core/bindings'
import { layoutJsonSchema } from '../core/schema'
import { validateLayout } from '../core/validate'
import type { BlockDefinition } from '../core/types'
import { builtinBlocks } from './builtins'
import { defaultBlocks } from './defaults'
import { isLinkField, linkField } from './link'

const TYPES = [
  'stack',
  'grid',
  'heading',
  'text',
  'richText',
  'image',
  'button',
  'link',
  'menu',
  'list',
  'listItem',
  'divider',
  'video',
  'field',
  'collectionList',
  'repeat',
]

type LooseField = { name?: string; type: string; relationTo?: unknown; fields?: LooseField[]; options?: unknown[]; admin?: { custom?: Record<string, unknown> } }

const fieldsOf = (blocks: BlockDefinition[], type: string) =>
  (blocks.find((b) => b.type === type)?.fields ?? []) as LooseField[]
const linkFields = (blocks: BlockDefinition[], type: string) =>
  fieldsOf(blocks, type).find((f) => f.name === 'link')?.fields ?? []

/** A link card with a video two levels down. */
const linkCard = (props: Record<string, unknown>) => ({
  version: 1,
  blocks: [{ id: 'l', type: 'link', slots: { children: [{ id: 's', type: 'stack', slots: { children: [{ id: 'v', type: 'video', props }] } }] } }],
})

const buttonLayout = (link: unknown) => ({ version: 1, blocks: [{ id: 'b', type: 'button', props: { label: 'Go', link } }] })

describe('defaultBlocks', () => {
  it('has the basic blocks', () => {
    assert.deepEqual(
      defaultBlocks({ builtins: false }).map((b) => b.type),
      TYPES,
    )
  })

  it('gives the button an optional icon and its side when the site lists icons', () => {
    assert.deepEqual(fieldsOf(defaultBlocks(), 'button').map((f) => f.name), ['label', 'link'])
    assert.equal(defaultBlocks().find((b) => b.type === 'button')?.parts, undefined)
    const blocks = defaultBlocks({ button: { icons: ['arrowRight', 'arrowUpRight'] } })
    const fields = fieldsOf(blocks, 'button')
    assert.deepEqual(fields.map((f) => f.name), ['label', 'link', 'icon', 'iconPosition'])
    assert.deepEqual(fields[2].options, [
      { label: 'arrow right', value: 'arrowRight' },
      { label: 'arrow up right', value: 'arrowUpRight' },
    ])
    assert.deepEqual(fields[3].admin?.custom?.builderCondition, { field: 'icon', truthy: true })
    assert.deepEqual(blocks.find((b) => b.type === 'button')?.parts, { icon: { label: 'Icon' } })
    assert.deepStrictEqual(JSON.parse(JSON.stringify(blocks)), blocks)
    const layout = { version: 1, blocks: [{ id: 'b', type: 'button', props: { label: 'Go', icon: 'arrowRight', iconPosition: 'start' }, partClassName: { icon: 'size-5' } }] }
    assert.deepEqual(validateLayout(layout, blocks), [])
    assert.equal(validateLayout({ version: 1, blocks: [{ id: 'b', type: 'button', props: { label: 'Go', icon: 'rocket' } }] }, blocks).length, 1)
  })

  it('is plain JSON data, so it can reach the admin client', () => {
    for (const blocks of [defaultBlocks(), defaultBlocks({ linkCollections: ['pages', 'posts'] })]) {
      assert.deepStrictEqual(JSON.parse(JSON.stringify(blocks)), blocks)
    }
  })

  it('uses the media collection option for image and video uploads', () => {
    const blocks = defaultBlocks({ mediaCollection: 'assets' })
    assert.equal(fieldsOf(blocks, 'image')[0]?.relationTo, 'assets')
    const uploads = fieldsOf(blocks, 'video').filter((f) => f.type === 'upload')
    assert.deepEqual(
      uploads.map((f) => [f.name, f.relationTo]),
      [
        ['video', 'assets'],
        ['phoneVideo', 'assets'],
        ['poster', 'assets'],
        ['previewVideo', 'assets'],
      ],
    )
    // The focal point pickers load their picture from the same collection.
    const focal = (type: string) => fieldsOf(blocks, type).find((f) => f.name === 'focal')?.admin?.custom?.builderFocal
    assert.deepEqual(focal('image'), { image: 'image', collection: 'assets' })
    assert.deepEqual(focal('video'), { image: 'poster', collection: 'assets' })
  })

  it('link group: reference only with link collections, polymorphic, with JSON conditions', () => {
    const plain = defaultBlocks()
    for (const type of ['button', 'link']) {
      assert.deepEqual(linkFields(plain, type).map((f) => f.name), ['type', 'url', 'newTab'], type)
    }

    const linked = defaultBlocks({ linkCollections: ['pages', 'posts'] })
    const fields = linkFields(linked, 'button')
    assert.deepEqual(fields.map((f) => f.name), ['type', 'url', 'reference', 'newTab'])
    const reference = fields.find((f) => f.name === 'reference')
    assert.deepEqual(reference?.relationTo, ['pages', 'posts'])
    assert.deepEqual(reference?.admin?.custom?.builderCondition, { field: 'type', equals: 'reference' })
    assert.deepEqual(fields.find((f) => f.name === 'url')?.admin?.custom?.builderCondition, { field: 'type', equals: 'url' })
  })

  it('video fields show by source', () => {
    const fields = fieldsOf(defaultBlocks(), 'video')
    const condition = (name: string) => fields.find((f) => f.name === name)?.admin?.custom?.builderCondition
    assert.deepEqual(condition('video'), { field: 'source', equals: 'upload' })
    assert.deepEqual(condition('url'), { field: 'source', equals: 'url' })
    assert.deepEqual(condition('phoneVideo'), { field: 'source', equals: 'upload' })
    assert.deepEqual(condition('phoneUrl'), { field: 'source', equals: 'url' })
    assert.equal(condition('poster'), undefined)
    assert.equal(fields.find((f) => f.name === 'url')?.admin?.custom?.builderFormat, 'videoUrl')
  })

  it('every AI example is a valid block, with and without link collections', () => {
    for (const blocks of [defaultBlocks({ builtins: false }), defaultBlocks({ builtins: false, linkCollections: ['pages'] })]) {
      for (const def of blocks) {
        assert.ok(def.ai?.description, `${def.type} has no AI description`)
        assert.ok(def.ai?.example, `${def.type} has no AI example`)
        const example = { id: 'b_example', type: def.type, ...def.ai?.example }
        // A block with `parents` is checked inside its first parent type.
        const parent = def.parents?.[0]
        const parentSlot = parent ? Object.keys(blocks.find((b) => b.type === parent)?.slots ?? {})[0] : undefined
        const root = parent && parentSlot ? { id: 'b_parent', type: parent, slots: { [parentSlot]: [example] } } : example
        const layout = { version: 1, blocks: [root] }
        // Bound props may stay empty: the document fills them.
        assert.deepEqual(withoutBoundRequired(validateLayout(layout, blocks), layout), [], def.type)
      }
    }
  })

  it('validates reference links as { relationTo, value }', () => {
    const blocks = defaultBlocks({ linkCollections: ['pages'] })
    assert.deepEqual(validateLayout(buttonLayout({ type: 'reference', reference: { relationTo: 'pages', value: 3 } }), blocks), [])
    assert.equal(validateLayout(buttonLayout({ type: 'reference', reference: 3 }), blocks).length, 1)
  })

  it('produces a serializable layout schema', () => {
    const schema = layoutJsonSchema(defaultBlocks({ builtins: false }))
    assert.deepEqual(Object.keys(schema.$defs as object), [...TYPES, '$motion'])
  })

  it('has an icon (the type name) and a library category for every block', () => {
    const categories = Object.fromEntries(defaultBlocks({ builtins: false }).map((b) => [b.type, [b.icon, b.category]]))
    assert.deepEqual(categories, {
      stack: ['stack', 'Layout'],
      grid: ['grid', 'Layout'],
      heading: ['heading', 'Content'],
      text: ['text', 'Content'],
      richText: ['richText', 'Content'],
      image: ['image', 'Media'],
      button: ['button', 'Interactive'],
      link: ['link', 'Interactive'],
      menu: ['menu', 'Interactive'],
      list: ['list', 'Content'],
      listItem: ['text', 'Content'],
      divider: ['divider', 'Layout'],
      video: ['video', 'Media'],
      field: ['field', 'Dynamic'],
      collectionList: ['collectionList', 'Dynamic'],
      repeat: ['repeat', 'Dynamic'],
    })
  })

  it('every block has a short description for editors, without code', () => {
    for (const def of defaultBlocks({ builtins: false })) {
      assert.ok(def.description, `${def.type} has no description`)
      assert.ok(def.description.split(' ').length <= 12, `${def.type}: description is too long`)
      assert.doesNotMatch(def.description, /[<>{}"$|]|\b[a-z]+-[a-z0-9]+\b/, `${def.type}: description has code`)
    }
  })

  it('tag selects show only the tag names', () => {
    const blocks = defaultBlocks()
    const labels = (type: string, name: string) =>
      (fieldsOf(blocks, type).find((f) => f.name === name)?.options ?? []).map((o) => (typeof o === 'string' ? o : (o as { label: string }).label))
    assert.deepEqual(labels('stack', 'as').slice(0, 3), ['div', 'section', 'header'])
    assert.deepEqual(labels('heading', 'level'), ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
    assert.deepEqual(labels('repeat', 'as'), ['div', 'ul (list)', 'ol (numbered list)', 'none'])
    assert.deepEqual(labels('collectionList', 'as'), ['div', 'ul (list)', 'ol (numbered list)', 'none'])
  })

  it('the collection list marks its sort, related filter and where fields for the inspector', () => {
    const fields = fieldsOf(defaultBlocks(), 'collectionList')
    const custom = (name: string) => fields.find((f) => f.name === name)?.admin?.custom
    assert.deepEqual(custom('sort')?.builderSort, { collectionField: 'collection' })
    assert.deepEqual(custom('filterField')?.builderRelated, { collectionField: 'collection', modeField: 'filterBy' })
    assert.deepEqual(custom('where')?.builderWhere, { collectionField: 'collection' })
    assert.deepEqual(custom('queryFilters')?.builderQueryFilters, { collectionField: 'collection' })
  })

  it('a link holds only non-interactive content, at any depth', () => {
    const slot = defaultBlocks().find((b) => b.type === 'link')?.slots?.children
    for (const type of ['link', 'button', 'menu', 'richText', 'collectionList', 'form']) {
      assert.ok(!slot?.allow?.includes(type), `${type} is allowed`)
      assert.ok(slot?.disallow?.includes(type), `${type} is not disallowed`)
    }
    assert.ok(slot?.allow?.includes('heading'))
  })

  it('a link holds a video only as a silent loop on hover', () => {
    const blocks = defaultBlocks()
    assert.deepEqual(validateLayout(linkCard({ playback: 'hover', source: 'url', url: '/a.mp4' }), blocks), [])
    for (const props of [{ source: 'url', url: '/a.mp4' }, { playback: 'dialog', source: 'url', url: '/a.mp4' }]) {
      const issues = validateLayout(linkCard(props), blocks)
      assert.equal(issues.length, 1)
      assert.equal(issues[0].code, 'nesting')
      assert.match(issues[0].message, /silent loop on hover/)
    }
    // The link's slot lists the video; slots that render inside a button or summary still refuse it.
    assert.ok(defaultBlocks().find((b) => b.type === 'link')?.slots?.children.allow?.includes('video'))
    assert.ok(builtinBlocks({ include: ['popup'] })[0].slots?.trigger.disallow?.includes('video'))
  })

  it('the image is optional, so a section with an empty image can publish', () => {
    const blocks = defaultBlocks()
    const layout = { version: 1, blocks: [{ id: 'i', type: 'image', props: { alt: 'Team' } }] }
    assert.deepEqual(validateLayout(layout, blocks), [])
  })

  it('the menu lists every class its component uses', () => {
    const menu = defaultBlocks().find((b) => b.type === 'menu')
    for (const name of ['group', 'md:contents', 'lg:hidden', 'group-open:block', 'aria-[current=page]:underline']) {
      assert.ok(menu?.classes?.includes(name), name)
    }
  })

  it('the menu lists the classes of its panel button, and the field lists its rich text classes', () => {
    const blocks = defaultBlocks()
    const menu = blocks.find((b) => b.type === 'menu')
    for (const name of ['mt-5', 'rounded-full', 'bg-[var(--color-primary,CanvasText)]']) assert.ok(menu?.classes?.includes(name), name)
    // No design-system class names: colours come from CSS variables with a system colour fallback.
    for (const name of ['bg-background', 'border-border', 'text-foreground', 'bg-primary']) assert.ok(!menu?.classes?.includes(name), name)
    const field = blocks.find((b) => b.type === 'field')
    for (const name of ['prose', 'max-w-none']) assert.ok(field?.classes?.includes(name), name)
  })

  it('heading and text wrap long words', () => {
    const blocks = defaultBlocks()
    for (const type of ['heading', 'text']) {
      assert.match(blocks.find((b) => b.type === type)?.defaultClassName ?? '', /(^|\s)break-words(\s|$)/, type)
    }
  })

  it('the list block starts without a list-style class', () => {
    const list = defaultBlocks().find((b) => b.type === 'list')
    assert.equal(list?.defaultClassName, 'pl-6 space-y-1')
  })
})

describe('linkField', () => {
  it('is a marked group, found by isLinkField', () => {
    const field = linkField({ name: 'cta', label: 'CTA', collections: ['pages'] })
    assert.equal(field.name, 'cta')
    assert.equal(field.label, 'CTA')
    assert.ok(isLinkField(field))
    assert.ok(isLinkField(JSON.parse(JSON.stringify(field))))
    assert.ok(!isLinkField({ type: 'group', name: 'link', fields: [] }))
    assert.ok(!isLinkField(null))
    for (const type of ['button', 'link']) {
      assert.ok(isLinkField(fieldsOf(defaultBlocks(), type).find((f) => f.name === 'link')), type)
    }
  })
})
