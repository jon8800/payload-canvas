// One hover video plays at a time. A video that starts stops the one before and drops its file,
// so a grid of hover videos keeps one video download open, not one per card the pointer crossed.
// No React: the hover and dialog components share it.

let current: HTMLVideoElement | null = null

/** Stops the video and drops its file, so the browser closes its download. The poster shows again. */
export function releaseVideo(video: HTMLVideoElement): void {
  video.pause()
  if (!video.getAttribute('src')) return
  video.removeAttribute('src')
  video.load()
}

/** Plays `src` muted in `video` and stops the video that played before. */
export function playHoverVideo(video: HTMLVideoElement, src: string): void {
  if (current && current !== video) releaseVideo(current)
  current = video
  if (video.getAttribute('src') !== src) video.src = src
  video.muted = true
  video.play().catch(() => {})
}

/** Pauses `video`. It keeps its file, so it goes on from the same frame on the next hover. */
export function pauseHoverVideo(video: HTMLVideoElement): void {
  video.pause()
}

/** Forgets `video` when it unmounts. */
export function forgetHoverVideo(video: HTMLVideoElement): void {
  if (current === video) current = null
  releaseVideo(video)
}

/** For tests: the video that plays now. */
export function currentHoverVideo(): HTMLVideoElement | null {
  return current
}
