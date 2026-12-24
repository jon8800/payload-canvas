// A/B tests: two blocks, two collections, a public count endpoint, and the sync that keeps the list
// of tests in step with the pages. Server entry, used by the plugin. docs/guide/ab-testing.md.

import type { CollectionConfig, Endpoint, Payload } from 'payload'

import type { BlockDefinition } from '../core/types'
import type { ShutdownWork } from '../live/runtime'
import { abTestBlocks } from './blocks'
import { abCountsCollection, abTestsCollection } from './collections'
import { AbCollector, defaultCounter } from './collect'
import { DEFAULT_AB_COUNTS_SLUG, DEFAULT_AB_TESTS_SLUG, type AbTestsOptions, type AbTestsServerConfig } from './config'
import { abTestEndpoints } from './endpoints'
import { AB_PATH, AB_TEST_BLOCK, AB_VARIANT_BLOCK } from './shared'
import { withAbSync } from './sync'

export type { AbTestsOptions, AbTestsServerConfig } from './config'
export { abTestsConfigOf } from './config'

/** What the editor needs. */
export type AbTestsClientConfig = { collection: string; endpoint: string }

export type ResolvedAbTests = {
  server: AbTestsServerConfig
  client: AbTestsClientConfig
  collector: AbCollector
  collections: CollectionConfig[]
  endpoints: Endpoint[]
  /** The hooks for one builder collection. */
  withSync: (collection: CollectionConfig, field: string) => CollectionConfig
  /** The sessions and the counts in memory, for the flush before the server stops. */
  shutdownWork: (sessions: ShutdownWork, payload: Payload) => ShutdownWork
}

/** The block list with the test blocks, or without them (`abTests: false`). */
export function withAbTestBlocks(blocks: BlockDefinition[], option: { linkCollections: string[] } | null): BlockDefinition[] {
  const others = blocks.filter((block) => block.type !== AB_TEST_BLOCK && block.type !== AB_VARIANT_BLOCK)
  return option ? [...others, ...abTestBlocks(option)] : others
}

/** Everything the plugin adds, from its `abTests` option (on by default; `false` turns it off). Throws on a slug clash. */
export function resolveAbTests(
  option: AbTestsOptions | boolean | undefined,
  args: { apiRoute: string; collections: readonly { slug: string }[]; linkCollections: string[] },
): ResolvedAbTests | null {
  if (option === false) return null
  const options = option === true || option === undefined ? {} : option
  const slug = options.slug ?? DEFAULT_AB_TESTS_SLUG
  const countsSlug = options.countsSlug ?? DEFAULT_AB_COUNTS_SLUG
  for (const [name, value] of Object.entries({ slug, countsSlug })) {
    if (args.collections.some((collection) => collection.slug === value) || (name === 'countsSlug' && value === slug)) {
      throw new Error(`[websiteBuilder] A collection named "${value}" already exists. Set \`abTests.${name}\` to another name, or \`abTests: false\`.`)
    }
  }
  const server: AbTestsServerConfig = {
    slug,
    countsSlug,
    endpoint: `${args.apiRoute}${AB_PATH}`,
    linkCollections: args.linkCollections,
    consent: options.consent === true,
    respectDoNotTrack: options.respectDoNotTrack === true,
    analytics: options.analytics === true,
    trustedIpHeader: options.trustedIpHeader ?? null,
  }
  const counter = defaultCounter(countsSlug)
  const collector = new AbCollector(server, counter)
  return {
    server,
    client: { collection: slug, endpoint: server.endpoint },
    collector,
    collections: [abTestsCollection(slug, countsSlug, options), abCountsCollection(countsSlug)],
    endpoints: abTestEndpoints(collector),
    withSync: (collection, field) => withAbSync(collection, { config: server, collection: collection.slug, field, collector }),
    shutdownWork: (sessions, payload) => ({
      stop: async () => void (await Promise.all([sessions.stop(), counter.flush(payload)])),
      unsaved: () => sessions.unsaved() + counter.waiting,
      leases: () => sessions.leases(),
    }),
  }
}
