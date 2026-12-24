// What `payload-mcp-toolkit` calls a tool, and the options of the builder's tools.

import type { PayloadRequest } from 'payload'
import type { ZodTypeAny } from 'zod'

import type { BlockDefinition, SectionDefinition } from '../core/types'

export type McpToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean }

export type BuilderMcpTool = {
  name: string
  description: string
  parameters: Record<string, ZodTypeAny>
  routing: { kind: 'collection'; action: 'read' | 'update' | 'create' | 'delete' }
  handler: (args: Record<string, unknown>, req: PayloadRequest, extra: unknown) => Promise<McpToolResult>
}

export type BuilderMcpCollection = {
  /** Name of the layout JSON field. Default "layout". */
  field?: string
  /** Frontend path of a document (the same function as in `websiteBuilder`). */
  url?: (doc: Record<string, unknown>) => string
  /** The documents render through templates (the same flag as in `websiteBuilder`). */
  templates?: boolean
}

/**
 * The options of `websiteBuilder` fit here as they are, so both can take one object:
 * `websiteBuilder(builder)` and `builderMcpTools(builder)`.
 */
export type BuilderMcpToolsOptions = {
  /** Default: `defaultBlocks()`, as in `websiteBuilder`. */
  blocks?: BlockDefinition[]
  sections?: SectionDefinition[]
  /** The same collections map as `websiteBuilder({ collections })`. */
  collections: Record<string, BuilderMcpCollection>
  /** The same `listCollections` as `websiteBuilder`: more collections the collection list block can show. */
  listCollections?: string[]
  /** Absolute site URL for `getPreviewUrl`. Default: Payload `serverURL`, then NEXT_PUBLIC_SERVER_URL, then the request origin. */
  siteUrl?: string
  /** Slug of payload-mcp-toolkit's API-keys collection, used to show the key name in the editor. */
  apiKeyCollection?: string
  /** The same `templates` options as `websiteBuilder`. Templates are on when a collection sets `templates: true`. */
  templates?: { slug?: string }
  /** The upload collection `generateImage` saves to: the same as `websiteBuilder({ ai: { mediaCollection } })`. Default "media". */
  mediaCollection?: string
  /** `websiteBuilder({ ai })`: only its `mediaCollection` is read. */
  ai?: { mediaCollection?: string }
  /**
   * The class tools (listClasses, getClass, upsertClass, deleteClass) for the editable classes of
   * `websiteBuilder({ classes })`. On by default; `false` leaves them out. `slug`: the same as
   * `classes.slug` there.
   */
  classes?: { slug?: string } | boolean
  /**
   * The A/B test tools (createAbTest, getAbTestResults, pickAbTestWinner). On by default, as
   * `websiteBuilder({ abTests })`; `false` leaves them out.
   */
  abTests?: object | boolean
  /**
   * The form tools (listForms, getForm, createForm, editFormFields, updateFormSettings) for the
   * forms of `websiteBuilder({ forms })`. Set the same value as there: `true`, or `{ collection }`.
   */
  forms?: { collection?: string } | boolean
}
