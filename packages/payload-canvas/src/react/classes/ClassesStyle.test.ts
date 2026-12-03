import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Suspense, type ReactElement } from 'react'

import { resolveClasses } from '../../classes'
import { CLASSES_CONFIG_KEY } from '../../classes/shared'
import { ClassesStyle, ClassesTags, classesCacheTag, DEFAULT_CLASSES_CACHE_TAG } from '../server'

const args = { apiRoute: '/api', css: { entry: 'x.css' }, blocks: [], collections: [], globals: [] }
const payloadWith = (server: unknown) => ({ config: { custom: { [CLASSES_CONFIG_KEY]: server } } }) as never

describe('ClassesStyle and Cache Components', () => {
  test('the classes config carries a cache tag: the default, or the option', () => {
    assert.equal(resolveClasses(undefined, args)!.server.cacheTag, DEFAULT_CLASSES_CACHE_TAG)
    assert.equal(resolveClasses({ cacheTag: 'site-classes' }, args)!.server.cacheTag, 'site-classes')
    assert.equal(classesCacheTag(payloadWith(resolveClasses({ cacheTag: 'site-classes' }, args)!.server)), 'site-classes')
    // A config stored before 0.6.17 has no tag.
    assert.equal(classesCacheTag(payloadWith({ slug: 'a', sheetSlug: 'b' })), 'builder-classes')
  })

  test('the database read sits inside a Suspense boundary, and a promise of Payload works', async () => {
    const element = ClassesStyle({ payload: Promise.resolve(payloadWith(null)) }) as ReactElement
    assert.equal(element.type, Suspense)
    // Without the classes config: nothing.
    assert.equal(await ClassesTags({ payload: Promise.resolve(payloadWith(null)) }), null)
  })
})
