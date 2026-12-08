import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CollectionConfig, Config, Field } from 'payload'

import { findBindingField, itemSources, scopeSources } from '../core/bindings'
import type { BindingField, BuilderClientConfig } from '../core/types'
import { websiteBuilder } from './index'
import { bindingSources, templatesCollection, TEMPLATES_CONFIG_KEY, validateConditions } from './templates'

const media: CollectionConfig = { slug: 'media', upload: true, fields: [{ name: 'alt', type: 'text' }] }
const users: CollectionConfig = { slug: 'users', auth: true, fields: [{ name: 'name', type: 'text' }] }
const categories: CollectionConfig = { slug: 'categories', fields: [{ name: 'title', type: 'text' }] }
const posts: CollectionConfig = {
  slug: 'posts',
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'featuredImage', type: 'upload', relationTo: 'media' },
    { name: 'author', type: 'relationship', relationTo: 'users' },
    { name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true },
    { name: 'secret', type: 'text', hidden: true },
    // Hidden in the admin and virtual: an afterRead hook fills it, so templates can show it.
    { name: 'readingTime', type: 'text', virtual: true, admin: { hidden: true, readOnly: true } },
    { name: 'internalNote', type: 'text', admin: { hidden: true } },
    { name: 'note', type: 'ui', admin: { components: { Field: 'x' } } } as Field,
    { type: 'row', fields: [{ name: 'excerpt', type: 'textarea', label: 'Summary' }] },
    { name: 'seo', type: 'group', fields: [{ name: 'description', type: 'text' }] },
    {
      name: 'faqs',
      type: 'array',
      fields: [
        { name: 'question', type: 'text' },
        { name: 'anchor', type: 'text', virtual: true, admin: { hidden: true, readOnly: true } },
      ],
    },
    { type: 'tabs', tabs: [{ name: 'extra', fields: [{ name: 'color', type: 'text' }] }] },
    { name: 'layout', type: 'json' },
  ],
}
const pages: CollectionConfig = { slug: 'pages', fields: [{ name: 'title', type: 'text' }] }

const find = (list: BindingField[] | undefined, path: string) => list?.find((f) => f.path === path)

describe('bindingSources', () => {
  const sources = bindingSources({
    collections: [media, users, categories, posts, pages],
    slugs: ['posts', 'media'],
    skip: { posts: new Set(['layout']) },
    withUrl: new Set(['posts']),
  })
  const list = sources.posts

  it('lists named fields with labels, groups and named tabs as children', () => {
    assert.equal(find(list, 'title')?.type, 'text')
    assert.equal(find(list, 'excerpt')?.label, 'Summary')
    assert.equal(find(list, 'featuredImage')?.label, 'Featured image')
    assert.deepEqual(find(list, 'seo')?.children?.map((f) => f.path), ['seo.description'])
    assert.deepEqual(find(list, 'extra')?.children?.map((f) => f.path), ['extra.color'])
  })
  it('gives array rows their id, which Payload adds', () => {
    assert.deepEqual(find(list, 'faqs')?.children?.map((f) => [f.path, f.type]), [
      ['faqs.question', 'text'],
      ['faqs.anchor', 'text'],
      ['faqs.id', 'text'],
    ])
  })
  it('keeps fields hidden only in the admin and virtual fields: a read gives them a value', () => {
    for (const path of ['readingTime', 'internalNote', 'faqs.anchor']) assert.ok(findBindingField(list, path), path)
    // A repeat over the array offers the row's hidden virtual field, so a bound chip finds it.
    const row = itemSources({ id: 'r', type: 'repeat', props: { path: 'faqs' } }, list, sources)
    assert.ok(findBindingField(row ?? [], 'anchor'))
    assert.ok(findBindingField(row ?? [], 'question'))
  })
  it('a block in a repeat item binds to the row, not to the collection root', () => {
    const layout = {
      version: 1 as const,
      blocks: [{ id: 'r', type: 'repeat', props: { path: 'faqs' }, slots: { item: [{ id: 'h', type: 'heading', bindings: { text: 'anchor' } }] } }],
    }
    const scope = scopeSources(layout, 'h', sources, 'posts') ?? []
    assert.ok(findBindingField(scope, 'anchor'))
    // `title` is a field of the post, not of the row: inside the row it is `$parent.title`.
    assert.equal(findBindingField(scope, 'title'), undefined)
    assert.ok(findBindingField(scope, '$parent.title'))
  })
  it('skips fields Payload never sends (hidden: true), ui and plugin fields, and adds id and timestamps', () => {
    for (const path of ['secret', 'note', 'layout']) assert.equal(find(list, path), undefined)
    for (const path of ['id', 'createdAt', 'updatedAt']) assert.ok(find(list, path), path)
  })
  it('starts with $url for collections with a url', () => {
    assert.equal(list[0].path, '$url')
    assert.equal(find(sources.media, '$url'), undefined)
  })
  it('follows relationships one hop, uploads with their file data', () => {
    const image = find(list, 'featuredImage')!
    assert.equal(image.relationTo, 'media')
    const paths = image.children!.map((f) => f.path)
    for (const path of ['featuredImage.alt', 'featuredImage.url', 'featuredImage.width']) assert.ok(paths.includes(path), path)
    const author = find(list, 'author')!
    // Auth fields (email) are private: never offered for binding.
    assert.ok(!author.children!.some((f) => f.path === 'author.email'))
    assert.ok(author.children!.some((f) => f.path === 'author.name'))
    const cats = find(list, 'categories')!
    assert.equal(cats.hasMany, true)
    assert.ok(cats.children!.some((f) => f.path === 'categories.title'))
  })
  it('gives upload collections their file fields and is JSON-safe', () => {
    assert.ok(find(sources.media, 'url'))
    assert.deepEqual(JSON.parse(JSON.stringify(sources)), sources)
  })
})

describe('websiteBuilder with templates', () => {
  const base: Config = { collections: [media, users, categories, posts, pages] } as Config
  const config = websiteBuilder({
    collections: {
      posts: { templates: true, url: (doc) => `/blog/${String(doc.slug)}` },
      pages: { url: (doc) => `/${String(doc.slug)}` },
    },
    css: { entry: 'globals.css' },
  })(base) as Config
  const bySlug = (slug: string) => config.collections!.find((c) => c.slug === slug)!
  const builderConfig = (slug: string, field = 'layout') => {
    const f = bySlug(slug).fields.find((x) => 'name' in x && x.name === field) as { admin: { custom: { builder: BuilderClientConfig } } }
    return f.admin.custom.builder
  }

  it('adds the templates collection with its fields and the builder field', () => {
    const templates = bySlug('builder-templates')
    const names = templates.fields.flatMap((f) => ('name' in f ? [f.name] : []))
    for (const name of ['name', 'targetCollection', 'isDefault', 'previewDocument', 'layout', 'layoutCss']) {
      assert.ok(names.includes(name), name)
    }
    const target = templates.fields.find((f) => 'name' in f && f.name === 'targetCollection') as { options: string[] }
    assert.deepEqual(target.options, [{ value: 'posts', label: 'Posts' }])
    assert.ok(templates.versions && typeof templates.versions === 'object' && templates.versions.drafts)
  })
  it('adds a template relationship to template-enabled collections only', () => {
    const field = bySlug('posts').fields.find((f) => 'name' in f && f.name === 'template') as { relationTo: string; filterOptions: unknown }
    assert.equal(field.relationTo, 'builder-templates')
    assert.deepEqual(field.filterOptions, { targetCollection: { equals: 'posts' } })
    assert.ok(!bySlug('pages').fields.some((f) => 'name' in f && f.name === 'template'))
  })
  it('puts the templates data on every builder field and on the server config', () => {
    for (const slug of ['posts', 'pages', 'builder-templates']) {
      const templates = builderConfig(slug).templates
      assert.equal(templates?.collection, 'builder-templates')
      assert.ok(templates?.sources.posts && templates.sources.pages, slug)
    }
    const postFields = builderConfig('posts').templates!.sources.posts
    assert.ok(!postFields.some((f) => ['layout', 'layoutCss', 'template'].includes(f.path)))
    // None of the fields the plugin adds, hidden or not, is offered for binding.
    const own = new Set(posts.fields.flatMap((f) => ('name' in f ? [f.name] : [])))
    const added = bySlug('posts').fields.flatMap((f) => ('name' in f && !own.has(f.name) ? [f.name] : []))
    assert.ok(added.length > 2, added.join())
    assert.deepEqual(postFields.filter((f) => added.includes(f.path)).map((f) => f.path), [])
    assert.ok((config.custom as Record<string, unknown>)[TEMPLATES_CONFIG_KEY])
  })
  it('limits the collection list to collections with a url', () => {
    const list = builderConfig('pages').blocks.find((b) => b.type === 'collectionList')!
    const field = list.fields.find((f) => 'name' in f && f.name === 'collection') as { type: string; options: string[] }
    assert.equal(field.type, 'select')
    assert.deepEqual(field.options, ['posts', 'pages'])
  })
  it('has no templates when no collection asks for them', () => {
    const plain = websiteBuilder({ collections: { pages: {} }, css: { entry: 'globals.css' } })(base) as Config
    assert.ok(!plain.collections!.some((c) => c.slug === 'builder-templates'))
    const f = plain.collections!.find((c) => c.slug === 'pages')!.fields.find((x) => 'name' in x && x.name === 'layout') as {
      admin: { custom: { builder: BuilderClientConfig } }
    }
    assert.equal(f.admin.custom.builder.templates, null)
  })
})

/** The builder config of the pages layout field. */
const builderOf = (config: Config) => {
  const f = config.collections!.find((c) => c.slug === 'pages')!.fields.find((x) => 'name' in x && x.name === 'layout') as {
    admin: { custom: { builder: BuilderClientConfig } }
  }
  return f.admin.custom.builder
}
/** A field of the collection list block in that config. */
const listField = (config: Config, name: string) =>
  builderOf(config).blocks.find((b) => b.type === 'collectionList')!.fields.find((f) => 'name' in f && f.name === name) as {
    options?: string[]
    relationTo?: string | string[]
  }

describe('websiteBuilder listCollections', () => {
  const testimonials: CollectionConfig = { slug: 'testimonials', fields: [{ name: 'quote', type: 'text' }] }
  const base: Config = { collections: [media, users, categories, posts, pages, testimonials] } as Config
  const run = (extra: Partial<Parameters<typeof websiteBuilder>[0]> = {}) =>
    websiteBuilder({
      collections: {
        posts: { templates: true, url: (doc) => `/blog/${String(doc.slug)}` },
        pages: {},
      },
      css: { entry: 'globals.css' },
      ...extra,
    })(base) as Config

  it('adds data collections after the collections with a url', () => {
    const config = run({ listCollections: ['testimonials', 'posts'] })
    assert.deepEqual(listField(config, 'collection').options, ['posts', 'testimonials'])
    assert.deepEqual(listField(config, 'ids').relationTo, ['posts', 'testimonials'])
  })
  it('gives the added collections binding fields, without $url', () => {
    const sources = builderOf(run({ listCollections: ['testimonials'] })).templates!.sources
    assert.ok(sources.testimonials?.some((f) => f.path === 'quote'))
    assert.ok(!sources.testimonials?.some((f) => f.path === '$url'))
  })
  it('keeps the collections with a url when it is left out', () => {
    assert.deepEqual(listField(run(), 'collection').options, ['posts'])
  })
  it('refuses a slug that is not a collection', () => {
    assert.throws(() => run({ listCollections: ['team'] }), /`listCollections` names "team"/)
  })
})

describe('templates admin option', () => {
  const base: Config = { collections: [media, users, categories, posts, pages] } as Config
  it('is merged into the templates collection admin', () => {
    const config = websiteBuilder({
      collections: { posts: { templates: true } },
      css: { entry: 'globals.css' },
      templates: { admin: { group: 'Design', hidden: true } },
    })(base) as Config
    const admin = config.collections!.find((c) => c.slug === 'builder-templates')!.admin!
    assert.equal(admin.group, 'Design')
    assert.equal(admin.hidden, true)
    assert.equal(admin.useAsTitle, 'name')
  })
})

describe('template conditions field', () => {
  it('is a JSON field on the templates collection', () => {
    const field = templatesCollection({ slug: 'builder-templates', targets: ['posts'] }).fields.find((f) => 'name' in f && f.name === 'conditions')
    assert.equal(field?.type, 'json')
    // Edited as condition rows, not raw JSON.
    assert.equal((field as { admin?: { components?: { Field?: unknown } } }).admin?.components?.Field, 'payload-canvas/client#TemplateConditionsField')
  })
  it('has a priority field that shows once the template has conditions', () => {
    const field = templatesCollection({ slug: 'builder-templates', targets: ['posts'] }).fields.find((f) => 'name' in f && f.name === 'priority') as
      | { type: string; defaultValue: unknown; admin: { condition: (data: Record<string, unknown>) => boolean } }
      | undefined
    assert.equal(field?.type, 'number')
    assert.equal(field?.defaultValue, 0)
    assert.equal(field?.admin.condition({ conditions: { category: { equals: 'news' } } }), true)
    for (const conditions of [null, undefined, {}]) assert.equal(field?.admin.condition({ conditions }), false)
  })
  it('accepts empty values and objects, refuses other JSON', () => {
    for (const ok of [null, undefined, '', {}, { category: { equals: 'news' } }]) assert.equal(validateConditions(ok), true)
    for (const bad of [[{ category: { equals: 'news' } }], 'category', 3, true]) assert.equal(typeof validateConditions(bad), 'string')
  })
})
