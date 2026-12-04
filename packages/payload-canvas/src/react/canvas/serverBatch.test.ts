import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { CanvasServer, CanvasServerRequest, CanvasServerResponse, CanvasServerSingleRequest } from '../render/canvasServerTypes'
import { batchedServer } from './serverBatch'

const scope = { document: { collection: 'pages', id: 1 }, context: null }

const answerOf = (request: CanvasServerSingleRequest): CanvasServerResponse =>
  request.kind === 'pageData' ? { kind: 'pageData', data: { n: 1 } } : request.kind === 'frame' ? { kind: 'frame', node: null, values: {} } : { kind: 'blocks', results: {} }

/** A fake action that knows batches (as `createCanvasServer` does). `delay`: ms per call. */
function fakeServer(options: { batches?: boolean; delay?: number } = {}) {
  const calls: CanvasServerRequest[] = []
  const server: CanvasServer = async (request) => {
    calls.push(request)
    if (options.delay) await new Promise((resolve) => setTimeout(resolve, options.delay))
    if (request.kind === 'batch') {
      if (options.batches === false) return { kind: 'error', error: 'Unknown request.' }
      return { kind: 'batch', responses: request.requests.map(answerOf) }
    }
    return answerOf(request)
  }
  return { server, calls }
}

test('the page data and the frame asked in one task go out as one call', async () => {
  const { server, calls } = fakeServer()
  const batched = batchedServer(server)
  const [data, frame] = await Promise.all([batched({ kind: 'pageData', scope }), batched({ kind: 'frame', scope })])
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.kind, 'batch')
  assert.deepEqual(data, { kind: 'pageData', data: { n: 1 } })
  assert.equal(frame.kind, 'frame')
})

test('one waiting request goes out alone, as it is', async () => {
  const { server, calls } = fakeServer()
  const response = await batchedServer(server)({ kind: 'pageData', scope })
  assert.deepEqual(calls, [{ kind: 'pageData', scope }])
  assert.equal(response.kind, 'pageData')
})

test('requests made while a call is on its way go out together after it', async () => {
  const { server, calls } = fakeServer({ delay: 5 })
  const batched = batchedServer(server)
  const first = batched({ kind: 'pageData', scope })
  // Let the first call start.
  await new Promise((resolve) => setTimeout(resolve, 1))
  const later = Promise.all([batched({ kind: 'frame', scope }), batched({ kind: 'blocks', scope, blocks: [] })])
  await Promise.all([first, later])
  assert.deepEqual(
    calls.map((call) => call.kind),
    ['pageData', 'batch'],
  )
})

test('an action without batches gets each request alone, now and later', async () => {
  const { server, calls } = fakeServer({ batches: false })
  const batched = batchedServer(server)
  const [data, frame] = await Promise.all([batched({ kind: 'pageData', scope }), batched({ kind: 'frame', scope })])
  assert.equal(data.kind, 'pageData')
  assert.equal(frame.kind, 'frame')
  await Promise.all([batched({ kind: 'pageData', scope }), batched({ kind: 'frame', scope })])
  assert.deepEqual(
    calls.map((call) => call.kind),
    ['batch', 'pageData', 'frame', 'pageData', 'frame'],
  )
})

const signedOut: CanvasServer = async () => ({ kind: 'error', error: 'Sign in to the admin to preview server blocks.' })

test('a failure of the whole call is the answer of every request in it', async () => {
  const batched = batchedServer(signedOut)
  const answers = await Promise.all([batched({ kind: 'pageData', scope }), batched({ kind: 'frame', scope })])
  assert.deepEqual(
    answers.map((answer) => answer.kind),
    ['error', 'error'],
  )
})
