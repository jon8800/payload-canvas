import type { CollectionConfig } from 'payload'

import {
  FixedToolbarFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '../access/anyone'
import { authenticated } from '../access/authenticated'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/** The resized copies are WebP: much smaller than JPEG and PNG. Applies to new uploads. */
const WEBP = { format: 'webp', options: { quality: 80 } } as const

export const Media: CollectionConfig = {
  slug: 'media',
  admin: {
    // The list is a grid (payload-media-gallery, in payload.config.ts). These columns are for the
    // table in upload pickers; the File Name column shows a thumbnail next to the name.
    defaultColumns: ['filename', 'alt', 'updatedAt'],
    useAsTitle: 'filename',
  },
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      //required: true,
    },
    {
      name: 'caption',
      type: 'richText',
      editor: lexicalEditor({
        features: ({ rootFeatures }) => {
          return [...rootFeatures, FixedToolbarFeature(), InlineToolbarFeature()]
        },
      }),
    },
  ],
  upload: {
    // Upload to the public/media directory in Next.js making them publicly accessible even outside of Payload
    staticDir: path.resolve(dirname, '../../public/media'),
    adminThumbnail: 'thumbnail',
    focalPoint: true,
    // Payload sends no cache headers, so browsers asked for every image again on every visit. An
    // image can be replaced under the same name: after an hour the browser checks in the background.
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=2592000')
      return headers
    },
    imageSizes: [
      {
        name: 'thumbnail',
        width: 300,
        formatOptions: WEBP,
      },
      {
        name: 'square',
        width: 500,
        height: 500,
        formatOptions: WEBP,
      },
      {
        name: 'small',
        width: 600,
        formatOptions: WEBP,
      },
      {
        name: 'medium',
        width: 900,
        formatOptions: WEBP,
      },
      {
        name: 'large',
        width: 1400,
        formatOptions: WEBP,
      },
      {
        name: 'xlarge',
        width: 1920,
        formatOptions: WEBP,
      },
      {
        name: 'og',
        width: 1200,
        height: 630,
        crop: 'center',
      },
    ],
  },
}
