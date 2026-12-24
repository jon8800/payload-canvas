// The two collections of the A/B tests. `builder-ab-tests`: one document per test, written by the
// plugin when its page is saved (./sync.ts); its list is the overview in the admin, and it outlives
// the test on the page. `builder-ab-counts`: visitors and conversions per test, version and day.

import type { CollectionConfig, PayloadRequest } from 'payload'

import { canEditDesign } from '../live/contentMode'
import { designAccess, isAdminUser } from '../plugin/access'
import { AB_GOAL_LABELS } from './blocks'
import type { AbTestsOptions } from './config'
import { allCountsOf } from './store'

const never = () => false
const editors = async ({ req }: { req: PayloadRequest }) => designAccess({ req }) && (await canEditDesign(req))

const cell = (name: string) => ({ components: { Cell: `payload-canvas/rsc#${name}` } })

export const AB_STATUS_LABELS = { draft: 'Not started', running: 'Running', finished: 'Finished' } as const

export function abTestsCollection(slug: string, countsSlug: string, options: Pick<AbTestsOptions, 'admin'> = {}): CollectionConfig {
  return {
    slug,
    labels: { singular: 'A/B test', plural: 'A/B tests' },
    // Only the plugin writes it (with access off). Designers may delete old tests.
    access: { read: ({ req }) => isAdminUser({ req }) || designAccess({ req }), create: never, update: never, delete: editors },
    disableDuplicate: true,
    disableBulkEdit: true,
    defaultSort: '-updatedAt',
    admin: {
      useAsTitle: 'name',
      defaultColumns: ['name', 'pageTitle', 'status', 'leader', 'updatedAt'],
      description: 'Every A/B test of the site. Make one in the builder: select a block, open its menu and choose \u201cTest another version\u201d.',
      ...options.admin,
    },
    hooks: {
      // The numbers go with the test.
      afterDelete: [
        async ({ doc, req }) => {
          await req.payload.db.deleteMany({ collection: countsSlug as never, where: allCountsOf(String(doc.key)), req })
        },
      ],
    },
    fields: [
      { name: 'name', type: 'text', admin: { readOnly: true, ...cell('AbTestNameCell') } },
      { name: 'results', type: 'ui', label: 'Results', admin: { disableListColumn: true, components: { Field: 'payload-canvas/rsc#AbTestResultsView' } } },
      { name: 'leader', type: 'ui', label: 'Result', admin: cell('AbTestLeaderCell') },
      { name: 'pageTitle', type: 'text', label: 'Page', admin: { readOnly: true, position: 'sidebar', ...cell('AbTestPageCell') } },
      {
        name: 'status',
        type: 'select',
        index: true,
        defaultValue: 'draft',
        options: Object.entries(AB_STATUS_LABELS).map(([value, label]) => ({ value, label })),
        admin: { readOnly: true, position: 'sidebar', description: 'What visitors get now, from the published page.' },
      },
      { name: 'goal', type: 'select', options: Object.entries(AB_GOAL_LABELS).map(([value, label]) => ({ value, label })), admin: { readOnly: true, position: 'sidebar' } },
      { name: 'startedAt', type: 'date', label: 'Started', admin: { readOnly: true, position: 'sidebar' } },
      { name: 'endedAt', type: 'date', label: 'Ended', admin: { readOnly: true, position: 'sidebar' } },
      // Goals reached by visitors who saw the test before a reset do not count.
      { name: 'resetAt', type: 'date', admin: { hidden: true } },
      { name: 'key', type: 'text', required: true, unique: true, index: true, admin: { hidden: true } },
      { name: 'blockId', type: 'text', admin: { hidden: true } },
      { name: 'pageCollection', type: 'text', index: true, admin: { hidden: true } },
      { name: 'pageId', type: 'text', index: true, admin: { hidden: true } },
      { name: 'versions', type: 'json', admin: { hidden: true } },
    ],
  }
}

export function abCountsCollection(slug: string): CollectionConfig {
  return {
    slug,
    labels: { singular: 'A/B test count', plural: 'A/B test counts' },
    access: { read: never, create: never, update: never, delete: never },
    admin: { hidden: true },
    timestamps: false,
    // One row per test, version and day: also when two servers write the first one together.
    indexes: [{ fields: ['test', 'version', 'day'], unique: true }],
    fields: [
      { name: 'test', type: 'text', required: true },
      { name: 'version', type: 'text', required: true },
      { name: 'day', type: 'text', required: true },
      { name: 'visitors', type: 'number', required: true, defaultValue: 0 },
      { name: 'conversions', type: 'number', required: true, defaultValue: 0 },
    ],
  }
}
