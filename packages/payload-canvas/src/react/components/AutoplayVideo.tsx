'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useCanvasMode } from '../render/canvasMode'
import { PHONE_MEDIA, REDUCED_MOTION, startsPlaying, videoSourceFor } from './videoPlayback'
import { mergeStyle } from '../render/style'

/** Plain data only: the server component `Video` renders this one. */
export type AutoplayVideoProps = {
  attributes: Record<string, string | number> & { style?: Record<string, string> }
  className?: string
  src: string
  /** A smaller copy for phones (`PHONE_MEDIA`). */
  phoneSrc?: string
  poster?: string
  loop: boolean
  muted: boolean
  controls: boolean
  style?: CSSProperties
}

/** How long the browser may put off the idle callback before the video starts anyway. */
const IDLE_TIMEOUT_MS = 2000

/**
 * Runs `run` once the page has loaded, painted, and the browser is idle, so the video's bytes do
 * not compete with the page's own files. With `wait` false it runs on the next tick. Returns a
 * cancel function.
 *
 * The load event can come before the first paint while hydration keeps the main thread busy, and
 * an idle callback can run before that paint too. The video then starts before the poster shows,
 * and Lighthouse counts its download in the page's LCP (seen on a home page: video fetch at 679 ms,
 * first paint at 680 ms, simulated LCP 4.2 s). The second animation frame after load runs only
 * after the browser has painted a frame.
 */
function whenPageIsIdle(run: () => void, wait: boolean): () => void {
  let cancelIdle: (() => void) | undefined
  const afterIdle = () => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS })
      cancelIdle = () => window.cancelIdleCallback(id)
      return
    }
    // Safari has no idle callback.
    const id = window.setTimeout(run, 200)
    cancelIdle = () => window.clearTimeout(id)
  }
  const idle = () => {
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(afterIdle)
    })
    cancelIdle = () => window.cancelAnimationFrame(frame)
  }
  if (!wait) {
    const id = window.setTimeout(run, 0)
    return () => window.clearTimeout(id)
  }
  if (document.readyState === 'complete') {
    idle()
    return () => cancelIdle?.()
  }
  window.addEventListener('load', idle, { once: true })
  return () => {
    window.removeEventListener('load', idle)
    cancelIdle?.()
  }
}

/**
 * An autoplaying `<video>` that starts from script, not with the `autoplay` attribute, so it can
 * ask first: it plays only when the visitor does not ask for less motion. Otherwise it shows the
 * poster and stays paused. A change of that setting plays or pauses it. A browser that refuses to
 * play (an unmuted video) keeps the poster too.
 *
 * The server HTML has the poster and no video file. The script sets one file as the `src`, the
 * phone copy on a narrow screen, after the page has loaded and the browser is idle. So the poster
 * paints first, and the browser never fetches both files, also when it cannot play the file (it
 * keeps the poster then). A video without a poster does not wait: it would be an empty box. A
 * paused video without controls loads no file at all.
 */
export function AutoplayVideo({ attributes, className, src, phoneSrc, poster, loop, muted, controls, style }: AutoplayVideoProps) {
  const ref = useRef<HTMLVideoElement>(null)
  const canvas = useCanvasMode() !== 'site'
  const [source, setSource] = useState<string>()

  // 1. Pick the file, once.
  useEffect(() => {
    if (canvas || source) return
    const motion = window.matchMedia(REDUCED_MOTION)
    let cancel: (() => void) | undefined
    const start = () => {
      cancel?.()
      cancel = undefined
      // Paused and without controls, the visitor only ever sees the poster.
      if (motion.matches && !controls) return
      cancel = whenPageIsIdle(() => setSource(videoSourceFor(src, phoneSrc, window.matchMedia(PHONE_MEDIA).matches)), Boolean(poster))
    }
    start()
    motion.addEventListener('change', start)
    return () => {
      cancel?.()
      motion.removeEventListener('change', start)
    }
  }, [canvas, controls, phoneSrc, poster, source, src])

  // 2. Play or pause the file, now and when the visitor's motion setting changes.
  useEffect(() => {
    const video = ref.current
    if (!video || !source) return
    const motion = window.matchMedia(REDUCED_MOTION)
    const sync = () => {
      if (!startsPlaying({ autoplay: true, canvas, reducedMotion: motion.matches })) {
        video.pause()
        return
      }
      // Hydration does not set the property; browsers allow autoplay only for muted videos.
      video.muted = muted
      video.play().catch(() => {})
    }
    sync()
    motion.addEventListener('change', sync)
    return () => motion.removeEventListener('change', sync)
  }, [canvas, muted, source])

  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- the block has no caption track field yet.
    <video
      ref={ref}
      {...attributes}
      className={className}
      src={source}
      poster={poster}
      loop={loop}
      muted={muted}
      controls={controls}
      playsInline
      // Nothing to load before the file is set. Playing loads what it needs.
      preload={source ? 'metadata' : 'none'}
      style={mergeStyle(attributes.style, style)}
    />
  )
}
