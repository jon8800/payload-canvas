import { post, type CanvasToAdmin } from '../../protocol'

/** Sends a message to the editor around the canvas. */
export function send(message: CanvasToAdmin) {
  post(window.parent, message)
}
