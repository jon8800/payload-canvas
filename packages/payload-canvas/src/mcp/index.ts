// MCP tools for the website builder, in the `payload-mcp-toolkit` `customTools` format.
// See docs/architecture.md section 13.
//
//   mcpToolkitPlugin({ customTools: builderMcpTools({ blocks, sections, collections }) })
//
// Every tool takes a `collection` argument and declares `routing: { kind: 'collection' }`, so the
// toolkit checks the API key's scope for that collection. Handlers run as the key's user with
// `overrideAccess: false`. Writes are commits to the document's live session, the same path as
// the editor's own edits, so AI changes merge with people's edits as they happen.

import { abTestMcpTools } from '../abtests/mcp'
import { classMcpTools } from '../classes/mcp'
import { createMcpContext, fail, loadDraft, text } from './context'
import { formMcpTools } from './forms'
import { imageTool } from './imageTool'
import { layoutTools } from './layoutTools'
import { libraryTools } from './libraryTools'
import { templateTools } from './templateTools'
import { svgTool } from './svgTool'
import { TRANSFER_GUIDE } from './transferGuide'
import type { BuilderMcpTool, BuilderMcpToolsOptions } from './types'

export { LAYOUT_GUIDE } from './libraryTools'
export { sectionInsertOps, withNewIds } from './shared'
export type { LiveActor } from '../live/types'
export type { BuilderMcpCollection, BuilderMcpTool, BuilderMcpToolsOptions, McpToolResult } from './types'

export function builderMcpTools(options: BuilderMcpToolsOptions): BuilderMcpTool[] {
  const context = createMcpContext(options)
  const { apply, blocksOf, collectionArg, currentLayout, formsSlug, idArg, siteOf, templatesSlug, touchedWarnings } = context

  const getTransferGuide: BuilderMcpTool = {
    name: 'getTransferGuide',
    routing: { kind: 'collection', action: 'read' },
    description:
      'How to rebuild a page from another platform (Webflow, Framer, WordPress, Shopify, Figma, any URL or a screenshot) on this site: what to read from the source, how it maps to blocks, how to compare. Call it first when the user asks to copy, move, import or recreate a page or a design.',
    // The guide is the same for every collection, so an agent may leave the argument out.
    parameters: { collection: collectionArg.default(Object.keys(options.collections)[0]!) },
    handler: async () => text(TRANSFER_GUIDE),
  }

  const formTools = formsSlug ? formMcpTools({ slug: formsSlug, apply, currentLayout, loadDraft, warnings: touchedWarnings, siteOf, text, fail }) : []
  const abTools =
    options.abTests === false
      ? []
      : abTestMcpTools({
          collectionArg,
          idArg,
          blocksOf,
          apply,
          layoutOf: async (req, collection, id) => (await currentLayout(req, collection, await loadDraft(req, collection, id))).layout,
          text,
          fail,
        })

  return [
    ...libraryTools(context),
    ...layoutTools(context),
    getTransferGuide,
    ...imageTool(context),
    ...svgTool(context),
    // Editable classes: listClasses, getClass, upsertClass, deleteClass.
    ...(options.classes === false ? [] : classMcpTools(options.classes === true ? {} : options.classes)),
    ...abTools,
    ...formTools,
    ...(templatesSlug ? templateTools(context, templatesSlug) : []),
  ]
}
