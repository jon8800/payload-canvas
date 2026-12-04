// Next.js runs the server actions of a page one after another. When the canvas opens, it asks for
// the page data and the page frame at the same time, and the second request waited for the first.
// `batchedServer` sends the requests that wait together as one `batch` call instead.

import type { CanvasServer, CanvasServerRequest, CanvasServerResponse, CanvasServerSingleRequest } from '../render/canvasServerTypes'
import { MAX_BATCH_REQUESTS } from '../render/canvasServerTypes'

type Waiting = { request: CanvasServerSingleRequest; resolve: (response: CanvasServerResponse) => void; reject: (error: unknown) => void }

/**
 * The canvas server action with batching. Requests made in the same task, and requests made while
 * a call is on its way, go out together in the next call. One waiting request goes out as it is.
 * An action that does not answer a batch (an app's own action that handles only the single kinds)
 * gets every request alone from then on.
 */
export function batchedServer(server: CanvasServer): CanvasServer {
  let waiting: Waiting[] = []
  let busy = false
  let scheduled = false
  let batches = true

  const sendOne = async (item: Waiting) => {
    try {
      item.resolve(await server(item.request))
    } catch (error) {
      item.reject(error)
    }
  }

  const flush = async () => {
    scheduled = false
    if (busy || waiting.length === 0) return
    const items = waiting.slice(0, MAX_BATCH_REQUESTS)
    waiting = waiting.slice(items.length)
    busy = true
    try {
      if (items.length === 1 || !batches) {
        for (const item of items) await sendOne(item)
        return
      }
      let response: CanvasServerResponse
      try {
        response = await server({ kind: 'batch', requests: items.map((item) => item.request) } as CanvasServerRequest)
      } catch (error) {
        for (const item of items) item.reject(error)
        return
      }
      if (response.kind === 'batch' && Array.isArray(response.responses) && response.responses.length === items.length) {
        items.forEach((item, i) => item.resolve(response.responses[i]!))
        return
      }
      // A failure of the whole call (not signed in) is every request's answer.
      if (response.kind === 'error' && response.error !== 'Unknown request.') {
        for (const item of items) item.resolve(response)
        return
      }
      // The action does not know batches: ask one by one, now and later.
      batches = false
      for (const item of items) await sendOne(item)
    } finally {
      busy = false
      if (waiting.length > 0) void flush()
    }
  }

  return (request) =>
    new Promise<CanvasServerResponse>((resolve, reject) => {
      // A batch from the caller goes out as it is.
      if (request.kind === 'batch') {
        server(request).then(resolve, reject)
        return
      }
      waiting.push({ request, resolve, reject })
      if (busy || scheduled) return
      scheduled = true
      // After the current task's synchronous work: the effects of one React commit all run before it.
      queueMicrotask(() => void flush())
    })
}
