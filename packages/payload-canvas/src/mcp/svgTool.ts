// SVG files over MCP: logos, drawings and icons of another site. The general upload tool takes
// photos only, because an SVG can hold code: this one cleans it, and Payload checks it again.

import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { createId } from '../core/ids'
import { svgFile, svgFilename } from '../core/svg'
import { guardedFetch } from '../forms/integrations/request'
import { collectionConfig, errorMessage, fail, type McpContext, text } from './context'
import type { BuilderMcpTool } from './types'

async function codeAt(url: string): Promise<string> {
  // Public HTTPS addresses only, also after a redirect.
  const response = await guardedFetch()(url)
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}.`)
  return response.text()
}

async function save(req: PayloadRequest, collection: string, svg: string, name: string, alt: string) {
  const config = collectionConfig(req, collection)
  if (!config?.upload) throw new Error(`"${collection}" is not an upload collection.`)
  const data = Buffer.from(svg)
  return (await req.payload.create({
    collection: collection as never,
    data: (config.fields.some((field) => 'name' in field && field.name === 'alt') ? { alt } : {}) as never,
    file: { data, mimetype: 'image/svg+xml', name: svgFilename(name, createId().replace(/^b_/, '')), size: data.byteLength },
    overrideAccess: false,
    user: req.user,
    req,
  })) as unknown as { id: string | number; url?: string; width?: number; height?: number; filename?: string }
}

/** uploadSvg. */
export function svgTool({ options, blocksOf }: McpContext): BuilderMcpTool[] {
  const media = options.mediaCollection ?? options.ai?.mediaCollection ?? 'media'
  const uploadSvg: BuilderMcpTool = {
    name: 'uploadSvg',
    routing: { kind: 'collection', action: 'create' },
    description: [
      `Saves an SVG (a logo, a drawing, an icon) in the media library ("${media}"), from its code or its address. Scripts are removed. For photos (JPEG, PNG, WebP, GIF) use uploadMedia.`,
      'A logo or a drawing: set the returned id as the image of an image block. An icon of one colour: set it as the "image" of an icon block, which draws it in the text colour, so size and colour classes and hover effects work.',
      'Each different SVG once: reuse the id. An icon the site\'s own icon set has needs no upload.',
    ].join('\n\n'),
    parameters: {
      collection: z.enum([media]).default(media).describe(`The upload collection. Always "${media}" (may be left out).`),
      code: z.string().optional().describe('The SVG code, "<svg …>…</svg>", as in the page\'s HTML. Give this or `url`.'),
      url: z.string().url().optional().describe('The public HTTPS address of an .svg file. Shorter than sending the code.'),
      name: z.string().min(1).max(80).describe('What it is, for the file name: "Acme logo", "Globe icon".'),
      alt: z.string().max(300).default('').describe('What it shows, for screen readers. Leave it out for decoration.'),
      color: z.string().max(60).optional().describe('For a picture that takes the text colour (currentColor): the colour it has on the source page, e.g. "#1f2937". Leave it out for icons.'),
    },
    handler: async (args, req) => {
      if (Boolean(args.code) === Boolean(args.url)) return fail('Give `code` or `url`, one of them.')
      try {
        const cleaned = svgFile(args.url ? await codeAt(String(args.url)) : String(args.code), { color: args.color as string | undefined })
        if (!cleaned.ok) return fail(cleaned.error)
        const doc = await save(req, media, cleaned.svg, String(args.name), String(args.alt ?? ''))
        const icon = cleaned.single && blocksOf(req).some((block) => block.type === 'icon')
        return text({
          ok: true,
          media: { id: doc.id, collection: media, url: doc.url, width: doc.width, height: doc.height, filename: doc.filename },
          ...(cleaned.notes.length > 0 ? { notes: cleaned.notes } : {}),
          next: `As a picture: {"type":"image","props":{"image":${JSON.stringify(doc.id)}}}.${icon ? ` As an icon: {"type":"icon","props":{"image":${JSON.stringify(doc.id)}},"className":"size-6 text-primary"}.` : ''}`,
        })
      } catch (error) {
        return fail(errorMessage(error))
      }
    },
  }
  return [uploadSvg]
}
