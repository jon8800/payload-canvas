// MCP tools for A/B tests, in the `payload-mcp-toolkit` `customTools` format. Registered by
// `builderMcpTools` (src/mcp). Changes go through the page's live session, like applyOperations.

import type { PayloadRequest } from 'payload'
import { z, type ZodTypeAny } from 'zod'

import type { BlockDefinition, Layout, Operation } from '../core/types'
import type { CommitResult } from '../live/session'
import type { BuilderMcpTool, McpToolResult } from '../mcp'
import { AB_TESTS_GUIDE, createAbTestOps, describeTests, pickWinnerOps, versionBlocks } from './agent'
import { abCollectorOf } from './endpoints'
import { AB_GOALS } from './shared'
import type { AbOps } from './ops'

export type AbTestMcpContext = {
  collectionArg: ZodTypeAny
  idArg: ZodTypeAny
  blocksOf: (req: PayloadRequest) => BlockDefinition[]
  apply: (req: PayloadRequest, collection: string, id: string, ops: (layout: Layout) => Operation[] | string) => Promise<CommitResult>
  /** The current draft, read as the user. Throws when the user may not read it. */
  layoutOf: (req: PayloadRequest, collection: string, id: string) => Promise<Layout>
  text: (value: unknown) => McpToolResult
  fail: (message: string, details?: unknown) => McpToolResult
}

const OFF = 'A/B tests are off on this site (websiteBuilder({ abTests: false })).'

export function abTestMcpTools({ collectionArg, idArg, blocksOf, apply, layoutOf, text, fail }: AbTestMcpContext): BuilderMcpTool[] {
  /** Commits what `plan` gives, and hands back the plan it used. */
  const run = async (args: Record<string, unknown>, req: PayloadRequest, plan: (layout: Layout) => AbOps) => {
    let used: AbOps | null = null
    const result = await apply(req, String(args.collection), String(args.id), (layout) => {
      used = plan(layout)
      return used.ok ? used.ops : used.error
    })
    return { result, plan: used as Extract<AbOps, { ok: true }> | null }
  }
  return [
    {
      name: 'createAbTest',
      routing: { kind: 'collection', action: 'update' },
      description: `Makes an A/B test from blocks of a page: they become version A, and a copy version B. Returns version B's blocks with their NEW ids. Saves a draft; the test does not run yet.\n\n${AB_TESTS_GUIDE}`,
      parameters: {
        collection: collectionArg,
        id: idArg,
        blockIds: z.array(z.string()).min(1).describe('The block to test, or several blocks that sit next to each other in one list (from getLayout). A whole section works best.'),
        name: z.string().max(80).optional().describe('A name for people, e.g. "Shorter headline".'),
        goal: z.enum(AB_GOALS).optional().describe('What counts: "click" (default: a link or button in the test), "block" (a click on goalBlocks), "form" (a form on the page is sent), "visit" (goalPage) or "event" (goalEvent).'),
        goalPage: z.string().optional().describe('For "visit": the address, e.g. "/thanks".'),
        goalEvent: z.string().max(60).optional().describe('For "event": the name the site passes to trackGoal().'),
        goalBlocks: z.array(z.string()).optional().describe('For "block": ids of the blocks to click. The copy of a block inside the test counts too.'),
      },
      handler: async (args, req) => {
        if (!abCollectorOf(req.payload)) return fail(OFF)
        const { result, plan } = await run(args, req, (layout) => createAbTestOps(layout, blocksOf(req), args as never))
        if (!result.ok || !plan) return fail(result.ok ? 'Nothing changed.' : result.error)
        return text({
          ok: true,
          testId: plan.testId,
          versionB: { id: plan.versionId, blocks: versionBlocks(plan.ops, plan.versionId) },
          next: `Change version B with applyOperations. To start the test: update { id: "${plan.testId}", props: { status: "running" } }, then publish the page.`,
        })
      },
    },
    {
      name: 'getAbTestResults',
      routing: { kind: 'collection', action: 'read' },
      description:
        'The A/B tests of a page with their numbers: visitors, conversions and rate of each version, the chance that it is the best, and `summary`, one sentence for people. `verdict`: "none", "early" (too little data), "leading" (one is ahead, not sure yet), "winner" or "same" (no real difference). Only "winner" names a winner.',
      parameters: { collection: collectionArg, id: idArg, testId: z.string().optional().describe('Only this test (the id of its abTest block).') },
      handler: async (args, req) => {
        const collector = abCollectorOf(req.payload)
        if (!collector) return fail(OFF)
        try {
          const layout = await layoutOf(req, String(args.collection), String(args.id))
          return text({ tests: await describeTests(req, collector, layout, args.testId as string | undefined) })
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    },
    {
      name: 'pickAbTestWinner',
      routing: { kind: 'collection', action: 'update' },
      description: 'Ends an A/B test: the blocks of one version take the place of the test, in the draft. Publish the page to show it to everyone. Read getAbTestResults first, and pick a version only when the user agrees or its verdict is "winner".',
      parameters: {
        collection: collectionArg,
        id: idArg,
        testId: z.string().describe('The id of the abTest block.'),
        version: z.string().describe('The version to keep: "A", "B", "C" or "D" (or its id).'),
      },
      handler: async (args, req) => {
        const { result } = await run(args, req, (layout) => pickWinnerOps(layout, blocksOf(req), args.testId, args.version))
        return result.ok ? text({ ok: true, kept: args.version, next: 'Publish the page to show it to everyone.' }) : fail(result.error)
      },
    },
  ]
}
