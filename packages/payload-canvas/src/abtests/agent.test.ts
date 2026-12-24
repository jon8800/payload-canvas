import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { systemPrompt } from '../ai/prompt'
import { runTool, toolDefinitions, Workspace, type ToolEnv } from '../ai/tools'
import { defaultBlocks } from '../blocks'
import { findBlock } from '../core/tree'
import type { Layout } from '../core/types'
import { builderMcpTools } from '../mcp'
import { abTestBlocks } from './blocks'
import { abTestsOf, abVersions } from './shared'

const blocks = [...defaultBlocks(), ...abTestBlocks()]
const layout: Layout = {
  version: 1,
  blocks: [
    { id: 'hero', type: 'stack', slots: { children: [{ id: 'h', type: 'heading', props: { text: 'Hello', level: '2' } }, { id: 'cta', type: 'button', props: { label: 'Go' } }] } },
    { id: 'end', type: 'text', props: { text: 'Bye' } },
  ],
}
const env: ToolEnv = { blocks, sections: [], bindingSources: null, searchMedia: async () => [], abTestResults: async (current) => abTestsOf(current) }
const call = async (name: string, input: unknown, workspace: Workspace) => {
  const outcome = await runTool(name, input, workspace, env)
  return { ...outcome, body: JSON.parse(outcome.content) as Record<string, unknown> }
}

const toolNames = (list: typeof blocks) => toolDefinitions({ ...env, blocks: list }).map((tool) => tool.name)

describe('the assistant and A/B tests', () => {
  it('makes a test, changes version B, reads it and keeps a version', async () => {
    const workspace = new Workspace(layout, blocks)
    const made = await call('createAbTest', { blockIds: ['hero'], name: 'Hero', goal: 'block', goalBlocks: ['cta'], goalPage: null }, workspace)
    assert.ok(made.ok, made.content)
    const { testId, versionB } = made.body as unknown as { testId: string; versionB: { id: string; blocks: Array<{ slots: { children: Array<{ id: string }> } }> } }
    const [heading, button] = versionB.blocks[0]!.slots.children
    assert.deepEqual(findBlock(workspace.layout, testId)!.props!.goalBlocks, ['cta', button!.id])
    const edited = await call('applyOperations', { operations: [{ type: 'update', id: heading!.id, props: { text: 'Hi there' } }] }, workspace)
    assert.ok(edited.ok)
    assert.equal(((await call('getAbTestResults', {}, workspace)).body.tests as unknown[]).length, 1)
    const kept = await call('pickAbTestWinner', { testId, version: 'B' }, workspace)
    assert.ok(kept.ok, kept.content)
    assert.equal(workspace.layout.blocks[0]!.slots!.children![0]!.props!.text, 'Hi there')
    assert.equal(workspace.layout.blocks.length, 2)
  })
  it('says what is wrong', async () => {
    const workspace = new Workspace(layout, blocks)
    for (const [input, message] of [
      [{ blockIds: ['nope'] }, /Pick a block/],
      [{ blockIds: ['h'], goal: 'visit' }, /needs .*goalPage/],
      [{ blockIds: ['h'], goal: 'block' }, /needs .*goalBlocks/],
      [{ blockIds: ['h'], goal: 'sell' }, /must be one of/],
    ] as const) assert.match((await call('createAbTest', input, workspace)).content, message)
    assert.match((await call('pickAbTestWinner', { testId: 'x', version: 'B' }, workspace)).content, /no test/)
    assert.equal(workspace.layout, layout, 'nothing changed')
  })
  it('refuses a test in content mode', async () => {
    const workspace = new Workspace(layout, blocks, { contentOnly: true })
    assert.match((await call('createAbTest', { blockIds: ['hero'] }, workspace)).content, /In content mode/)
  })
  it('has the tools and the guide only when the blocks are there', () => {
    assert.ok(toolNames(blocks).includes('createAbTest'))
    assert.ok(!toolNames(defaultBlocks()).includes('createAbTest'))
    const prompt = (list: typeof blocks) => systemPrompt({ blocks: list, sections: [], tokens: null, bindings: false })
    assert.match(prompt(blocks), /A\/B TESTS/)
    assert.doesNotMatch(prompt(defaultBlocks()), /A\/B TESTS/)
  })
})

const names = (abTests?: boolean) =>
  builderMcpTools({ collections: { pages: {} }, ...(abTests === undefined ? {} : { abTests }) }).map((tool) => tool.name)

describe('the MCP tools', () => {
  it('are there unless the option is false', () => {
    for (const name of ['createAbTest', 'getAbTestResults', 'pickAbTestWinner']) {
      assert.ok(names().includes(name))
      assert.ok(!names(false).includes(name))
    }
  })
})

it('a version keeps its place in the list of versions', () => {
  assert.deepEqual(abVersions({ slots: { versions: [{ id: 'a', type: 'abVariant' }, { id: 'x', type: 'text' }, { id: 'b', type: 'abVariant', hidden: true }] } }).map((v) => v.id), ['a'])
})
