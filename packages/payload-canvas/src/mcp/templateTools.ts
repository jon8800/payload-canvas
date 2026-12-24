// Templates: layouts that render every document of a collection, and the fields they can bind to.

import { z } from 'zod'

import { TEMPLATE_CONDITIONS_FIELD, TEMPLATE_DEFAULT_FIELD, TEMPLATE_LAYOUT_FIELD, TEMPLATE_PREVIEW_FIELD, TEMPLATE_PRIORITY_FIELD, TEMPLATE_TARGET_FIELD, templateConditions } from '../core/bindings'
import { normalizeLayout } from '../core/tree'
import { builderViewPath } from '../plugin/links'
import { templatesConfigOf } from '../plugin/templates'
import { errorMessage, fail, type McpContext, text } from './context'
import { BINDINGS_GUIDE } from './shared'
import type { BuilderMcpTool } from './types'

/** listTemplates and getBindingSources. */
export function templateTools(context: McpContext, templatesSlug: string): BuilderMcpTool[] {
  const { templateTargets, listable } = context

  const listTemplates: BuilderMcpTool = {
    name: 'listTemplates',
    routing: { kind: 'collection', action: 'read' },
    description: [
      `Lists the templates: layouts that render every document of a collection (${templateTargets.join(', ')}). A document uses its own template (its "template" field), else the published template with the highest "${TEMPLATE_PRIORITY_FIELD}" whose "${TEMPLATE_CONDITIONS_FIELD}" (a Payload where query against the document, e.g. { "featured": { "equals": true } }) match it (equal priority: the older template), else its collection's default template.`,
      `To edit a template, call getLayout and applyOperations with collection "${templatesSlug}" and the template id. Bind props to the document's fields with "bindings" (getBindingSources lists the fields). To create a template, use createDocument on "${templatesSlug}" with { name, ${TEMPLATE_TARGET_FIELD}, ${TEMPLATE_DEFAULT_FIELD} } and optional ${TEMPLATE_CONDITIONS_FIELD} and ${TEMPLATE_PRIORITY_FIELD}.`,
    ].join('\n'),
    parameters: {
      collection: z.enum([templatesSlug]).default(templatesSlug).describe(`Always "${templatesSlug}" (may be left out).`),
      target: z.enum(templateTargets as [string, ...string[]]).optional().describe('Only templates for this collection.'),
    },
    handler: async (args, req) => {
      try {
        const result = await req.payload.find({
          collection: templatesSlug as never,
          where: args.target ? { [TEMPLATE_TARGET_FIELD]: { equals: args.target } } : {},
          depth: 0,
          limit: 200,
          draft: true,
          overrideAccess: false,
          user: req.user,
          req,
        })
        const adminRoute = req.payload.config.routes?.admin ?? '/admin'
        return text({
          collection: templatesSlug,
          templates: (result.docs as Record<string, unknown>[]).map((doc) => ({
            id: doc.id,
            name: doc.name,
            target: doc[TEMPLATE_TARGET_FIELD],
            isDefault: doc[TEMPLATE_DEFAULT_FIELD] === true,
            ...(templateConditions(doc) ? { conditions: templateConditions(doc) } : {}),
            ...(typeof doc[TEMPLATE_PRIORITY_FIELD] === 'number' && doc[TEMPLATE_PRIORITY_FIELD] !== 0 ? { priority: doc[TEMPLATE_PRIORITY_FIELD] } : {}),
            ...(doc[TEMPLATE_PREVIEW_FIELD] ? { previewDocument: doc[TEMPLATE_PREVIEW_FIELD] } : {}),
            ...(doc._status ? { status: doc._status } : {}),
            blocks: normalizeLayout(doc[TEMPLATE_LAYOUT_FIELD]).blocks.length,
            editorPath: builderViewPath(adminRoute, templatesSlug, String(doc.id)),
          })),
          next: 'getLayout to read a template. getBindingSources for the fields its blocks can bind to.',
        })
      } catch (error) {
        return fail(errorMessage(error))
      }
    },
  }

  const sourceSlugs = [...new Set([...templateTargets, ...listable])]
  const getBindingSources: BuilderMcpTool = {
    name: 'getBindingSources',
    routing: { kind: 'collection', action: 'read' },
    description: [
      'Lists the fields of a collection that block props can bind to, as dot paths (e.g. "title", "featuredImage", "author.name", "categories.title"). Relationship and upload fields include the related document\'s fields (one level).',
      'The result\'s `guide` explains bindings (paths, $url, $item, $index, $parent, $page, fallbacks, formatters, template strings) and VISIBILITY conditions. Both work only in templates and inside collection list or repeat items.',
    ].join('\n'),
    parameters: {
      collection: ((arg) => (sourceSlugs.length === 1 ? arg.default(sourceSlugs[0]!) : arg))(
        z.enum(sourceSlugs as [string, ...string[]]).describe(`A template target or a collection a list can show. One of: ${sourceSlugs.join(', ')}.`),
      ),
    },
    handler: async (args, req) => {
      const sources = templatesConfigOf(req.payload)?.sources[String(args.collection)]
      if (!sources) return fail(`No bindable fields for "${String(args.collection)}". Is websiteBuilder configured with templates?`)
      return text({ collection: args.collection, fields: sources, guide: BINDINGS_GUIDE })
    },
  }

  return [listTemplates, getBindingSources]
}
