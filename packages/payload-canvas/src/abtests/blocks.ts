// The blocks of an A/B test. Client-safe. The plugin adds them (`websiteBuilder({ abTests })`);
// a site does not list them itself.

import { linkField, when } from '../blocks/link'
import { defineBlock } from '../core/blocks'
import { markPackageBlocks } from '../core/uniqueBlocks'
import type { BlockDefinition } from '../core/types'
import { AB_CONTENT_SLOT, AB_MAX_VERSIONS, AB_MIN_VERSIONS, AB_TEST_BLOCK, AB_VARIANT_BLOCK, AB_VERSIONS_SLOT, type AbGoal } from './shared'

/** The goals as the editor names them. */
export const AB_GOAL_LABELS: Record<AbGoal, string> = {
  click: 'Click a link or button in the test',
  block: 'Click a block you choose',
  form: 'Send a form on this page',
  visit: 'Visit a page',
  event: 'Custom event (for developers)',
}

/** Content mode never edits a test's settings, whatever their field type. */
const DESIGN = { builderContent: false }

export type AbTestBlockOptions = {
  /** Collections the goal "Visit a page" can point to. */
  linkCollections?: string[]
}

export function abTestBlock(options: AbTestBlockOptions = {}): BlockDefinition {
  const page = linkField({ name: 'goalPage', label: 'Page to visit', collections: options.linkCollections })
  return defineBlock({
    type: AB_TEST_BLOCK,
    label: 'A/B test',
    description: 'Shows visitors one of up to four versions and counts which one works best.',
    icon: 'abTest',
    category: 'Interactive',
    // It adds no element of its own to the layout.
    styles: false,
    defaultTab: 'content',
    fields: [
      { name: 'name', type: 'text', label: 'Name', maxLength: 80, admin: { placeholder: 'For example: Shorter headline', custom: DESIGN } },
      {
        name: 'goal',
        type: 'select',
        label: 'What counts as a success?',
        defaultValue: 'click',
        options: Object.entries(AB_GOAL_LABELS).map(([value, label]) => ({ value, label })),
        admin: { custom: DESIGN },
      },
      { ...page, fields: page.fields.filter((field) => !('name' in field) || field.name !== 'newTab'), admin: { custom: { ...page.admin?.custom, ...DESIGN, ...when('goal', 'visit').custom } } },
      {
        name: 'goalEvent',
        type: 'text',
        label: 'Event name',
        maxLength: 60,
        admin: { placeholder: 'signup', description: 'The site calls trackGoal(\u2018signup\u2019) when it happens.', custom: { ...DESIGN, ...when('goal', 'event').custom } },
      },
      // The panel of the test edits these (admin/editor/abtest).
      { name: 'goalBlocks', type: 'text', hasMany: true, admin: { hidden: true, custom: DESIGN } },
      { name: 'status', type: 'select', defaultValue: 'draft', options: ['draft', 'running', 'finished'], admin: { hidden: true, custom: DESIGN } },
      { name: 'key', type: 'text', admin: { hidden: true, custom: DESIGN } },
    ],
    slots: {
      [AB_VERSIONS_SLOT]: {
        label: 'Versions',
        allow: [AB_VARIANT_BLOCK],
        min: AB_MIN_VERSIONS,
        max: AB_MAX_VERSIONS,
        itemLabel: 'Version {letter}',
      },
    },
    ai: {
      description:
        `An A/B test: each visitor sees one of its versions and keeps it; the site counts visitors and conversions. Its "${AB_VERSIONS_SLOT}" ` +
        `slot holds 2 to 4 "${AB_VARIANT_BLOCK}" blocks: the first is version A (the original, shown to search engines and when no ` +
        'test runs), then B, C, D. Make one with createAbTest, which wraps existing blocks and copies them as version B; then change ' +
        'version B with "update". Change ONE idea per test (the headline, the button text, the picture) and keep the rest equal. ' +
        '"goal": "click" (a link or button in the test), "block" (a click on a block in "goalBlocks", a list of block ids; for a block ' +
        'inside the versions list its copy in every version), "form" (a form on the page is sent), "visit" ("goalPage": { type: "url", ' +
        'url: "/thanks" } or a reference) or "event" ("goalEvent": a name the site reports). "status": "draft" (visitors see version A), ' +
        '"running" (counts, once the page is published) or "finished" (version A shows again). Do not change the versions of a running ' +
        'test: the numbers would mix. It has no className, and a test never contains another test. It must not sit inside a form.',
      example: {
        type: AB_TEST_BLOCK,
        props: { name: 'Shorter headline', goal: 'click' },
        slots: {
          [AB_VERSIONS_SLOT]: [
            { id: 'b_example_1', type: AB_VARIANT_BLOCK, slots: { [AB_CONTENT_SLOT]: [{ id: 'b_example_2', type: 'heading', props: { text: 'The complete guide to better coffee at home', level: '2' } }] } },
            { id: 'b_example_3', type: AB_VARIANT_BLOCK, slots: { [AB_CONTENT_SLOT]: [{ id: 'b_example_4', type: 'heading', props: { text: 'Better coffee at home', level: '2' } }] } },
          ],
        },
      },
    },
  })
}

export function abVariantBlock(): BlockDefinition {
  return defineBlock({
    type: AB_VARIANT_BLOCK,
    label: 'Version',
    description: 'One version of an A/B test.',
    icon: 'abVariant',
    category: 'Interactive',
    parents: [AB_TEST_BLOCK],
    styles: false,
    fields: [
      { name: 'share', type: 'number', label: 'Share of visitors (percent)', min: 0, max: 100, admin: { hidden: true, custom: DESIGN } },
    ],
    slots: { [AB_CONTENT_SLOT]: { label: 'Content', disallow: [AB_TEST_BLOCK], description: 'What visitors with this version see' } },
    ai: {
      description:
        `One version of an "${AB_TEST_BLOCK}" (only there). Its "${AB_CONTENT_SLOT}" slot holds the blocks visitors with this version see. ` +
        '"share": its part of the visitors in percent; leave it out for an equal split. A changed share never moves visitors who already have a version.',
      example: { type: AB_VARIANT_BLOCK, slots: { [AB_CONTENT_SLOT]: [{ id: 'b_example_1', type: 'text', props: { text: 'Version B' } }] } },
    },
  })
}

export const abTestBlocks = (options: AbTestBlockOptions = {}): BlockDefinition[] => markPackageBlocks([abTestBlock(options), abVariantBlock()])
