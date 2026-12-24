// Options of the A/B tests and what the plugin stores for the server. Type imports only from
// `payload`: the site's render helpers import this file.

import type { CollectionConfig } from 'payload'

import type { TrustedIpHeader } from '../forms/spam'
import { AB_CONFIG_KEY } from './shared'

export type AbTestsOptions = {
  /** Slug of the collection that lists the tests. Default "builder-ab-tests". */
  slug?: string
  /** Slug of the hidden collection with the daily numbers. Default "builder-ab-counts". */
  countsSlug?: string
  /** Merged into the test list's `admin` options (e.g. `group`). */
  admin?: CollectionConfig['admin']
  /**
   * `true`: before a visitor agrees, they see version A, and nothing is stored in their browser or
   * counted. The site calls `setAbTestConsent(true)` (`payload-canvas/react`) after its consent
   * banner. Default false: the tests store only which version a browser got, never who it is.
   */
  consent?: boolean
  /** `true`: visitors whose browser sends Do Not Track or Global Privacy Control see version A and do not count. Default false. */
  respectDoNotTrack?: boolean
  /**
   * `true`: when a visitor sees a test, its name and version go to `window.dataLayer`
   * (`{ event: 'ab_test', ab_test, ab_version }`) and to a `payload-canvas:ab-test` window event, so
   * Google Analytics and other tools can use them. Default false.
   */
  analytics?: boolean
  /**
   * The request header with the visitor's IP, set by your proxy, to limit how much one address can
   * count. The address stays in memory for a few minutes, as a hash, and is never stored or logged.
   * Default: none, then only a limit per test applies.
   */
  trustedIpHeader?: TrustedIpHeader
}

/** Stored under `AB_CONFIG_KEY` in `config.custom`. */
export type AbTestsServerConfig = {
  slug: string
  countsSlug: string
  /** Full API path that takes the counts, e.g. "/api/builder/ab". */
  endpoint: string
  /** Collections the goal "Visit a page" can point to. */
  linkCollections: string[]
  consent: boolean
  respectDoNotTrack: boolean
  analytics: boolean
  trustedIpHeader: TrustedIpHeader | null
}

export const DEFAULT_AB_TESTS_SLUG = 'builder-ab-tests'
export const DEFAULT_AB_COUNTS_SLUG = 'builder-ab-counts'

/** The settings the plugin stored on the Payload config. Null without the plugin or with `abTests: false`. */
export function abTestsConfigOf(config: { custom?: Record<string, unknown> } | undefined): AbTestsServerConfig | null {
  const value = config?.custom?.[AB_CONFIG_KEY] as AbTestsServerConfig | undefined
  return typeof value?.slug === 'string' ? value : null
}
