import type { Field } from 'payload'

import { defineBlock } from '../../core/blocks'
import type { BlockDefinition } from '../../core/types'

export const ICON_BLOCK = 'icon'

/** "arrowUpRight" -> "arrow up right". */
export const iconLabel = (name: string) => name.replace(/([A-Z])/g, ' $1').toLowerCase()

export type IconBlockOptions = {
  /** The upload collection of an editor's own icons. Default "media". */
  mediaCollection?: string
}

/**
 * One icon: from the site's own icon set, or an SVG from the media library, drawn in the text
 * colour. `names` are the keys of the site's icon map, as plain
 * strings, so the Payload config never loads the icon components. The components come from
 * `builtinComponents({ icons })` in `payload-canvas/react`. Without names, only own icons.
 */
export function iconBlock(names: readonly string[], options: IconBlockOptions = {}): BlockDefinition {
  const inSet = names.length > 0
  return defineBlock({
    type: ICON_BLOCK,
    label: 'Icon',
    description: inSet ? 'A small icon from the site’s icon set, or your own SVG.' : 'A small icon from an SVG file.',
    icon: 'icon',
    category: 'Content',
    // An icon may go straight into a link (an arrow at the end of a linked row).
    inline: true,
    fields: [
      ...(inSet
        ? ([
            {
              name: 'name',
              type: 'select',
              label: 'Icon',
              required: true,
              defaultValue: names[0],
              options: names.map((value) => ({ label: iconLabel(value), value })),
              // An own icon takes its place.
              admin: { custom: { builderCondition: { field: 'image', truthy: false } } },
            },
          ] satisfies Field[])
        : []),
      {
        name: 'image',
        type: 'upload',
        relationTo: (options.mediaCollection ?? 'media') as never,
        label: inSet ? 'Your own icon' : 'Icon',
        required: !inSet,
        admin: { description: 'An SVG file with one colour. It takes the text colour.', custom: { builderGenerate: false } },
      },
      {
        name: 'label',
        type: 'text',
        label: 'Name for screen readers',
        localized: true,
        admin: { placeholder: 'None: decoration only' },
      },
    ],
    defaultClassName: 'size-6',
    ai: {
      description:
        `One icon, drawn in the current text colour. Its className sets the size and colour ("size-5 text-primary"). ` +
        (inSet ? `"name": an icon of the site's set: ${names.join(', ')}. ` : '') +
        `"image": the id of an SVG with one colour in the media library${inSet ? ', used instead of "name" when the set has no match' : ''} ` +
        `(over MCP, uploadSvg saves one). An SVG with several colours is an image block. Leave "label" empty when the icon is decoration; set it ` +
        '("Yes", "No") when the icon is the only thing that says something. It may go straight into a link block: ' +
        'a link with a text and an arrow icon is a button with an icon.',
      example: { type: ICON_BLOCK, props: inSet ? { name: names[0] } : { image: 12 }, className: 'size-6' },
    },
  })
}
