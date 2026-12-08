'use client'

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type Ref } from 'react'

import { useCanvasMode } from '../render/canvasMode'
import { CloseIcon } from './builtins/glyphs'
import { forgetHoverVideo, pauseHoverVideo, playHoverVideo } from './hoverVideos'
import { REDUCED_MOTION, videoSources } from './videoPlayback'
import { mergeStyle } from '../render/style'

// The video block's hover and dialog modes. Plain data only: the server component `Video`
// renders these, and each loads its JavaScript only on pages that use it (`./lazy`).

type Attrs = Record<string, string | number> & { style?: Record<string, string> }

/** True when the visitor asks for less motion. */
const reducedMotion = () => window.matchMedia(REDUCED_MOTION).matches

/** A mouse or a pen. A touch has no hover: a tap follows the link at once. */
const hovers = (event: { pointerType: string }) => event.pointerType !== 'touch'

export type HoverVideoProps = {
  attributes: Attrs
  className?: string
  poster?: string
  /** The silent loop: the block's preview video, else the video itself. */
  src: string
  style?: CSSProperties
}

/**
 * The poster, and a silent loop that plays while the pointer is over the video or over the link
 * or button around it, or while that link or button has the focus. One hover video plays at a
 * time (`./hoverVideos`). It loads no file before the first hover. Never on the canvas, never for
 * a visitor who asks for less motion.
 */
export function HoverVideo({ attributes, className, poster, src, style }: HoverVideoProps) {
  const ref = useRef<HTMLVideoElement>(null)
  const canvas = useCanvasMode() !== 'site'

  useEffect(() => {
    const video = ref.current
    if (!video || canvas) return
    // A card that is one link plays its video while the pointer is anywhere on the card.
    const target: HTMLElement = video.closest('a, button') ?? video
    const start = () => {
      if (!reducedMotion()) playHoverVideo(video, src)
    }
    const stop = () => pauseHoverVideo(video)
    const enter = (event: PointerEvent) => {
      if (hovers(event)) start()
    }
    target.addEventListener('pointerenter', enter)
    target.addEventListener('pointerleave', stop)
    target.addEventListener('focusin', start)
    target.addEventListener('focusout', stop)
    return () => {
      target.removeEventListener('pointerenter', enter)
      target.removeEventListener('pointerleave', stop)
      target.removeEventListener('focusin', start)
      target.removeEventListener('focusout', stop)
      forgetHoverVideo(video)
    }
  }, [canvas, src])

  return (
    <video
      ref={ref}
      {...attributes}
      data-video-hover=""
      className={className}
      poster={poster}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden="true"
      tabIndex={-1}
      style={mergeStyle(attributes.style, style)}
    />
  )
}

/** What the dialog plays: a file (with an optional phone copy), or a YouTube or Vimeo player. */
export type DialogMain = { kind: 'file'; src: string; phoneSrc?: string } | { kind: 'embed'; embedUrl: string; title: string }

export type DialogVideoProps = {
  attributes: Attrs
  className?: string
  poster?: string
  /** A silent loop in the button: it plays on hover, or all the time with `autoplay`. */
  previewSrc?: string
  autoplay: boolean
  main: DialogMain
  playLabel: string
  /** Names the video for screen readers. */
  title?: string
  closeLabel: string
  /** The classes and canvas attributes of the parts `play`, `dialog` and `close`. */
  parts: { play?: Attrs; dialog?: Attrs; close?: Attrs }
  style?: CSSProperties
}

/** True when the click lies outside the element's box: a click on the backdrop of a modal dialog. */
function outside(element: Element, event: MouseEvent) {
  const box = element.getBoundingClientRect()
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
}

function PlayMark() {
  return (
    <svg data-video-play-mark="" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 1.5v9l8-4.5z" fill="currentColor" />
    </svg>
  )
}

/**
 * A button (the poster or a silent loop, and the play label) that opens the video with sound and
 * controls in a native modal `<dialog>`. The dialog keeps the focus inside and closes on Escape,
 * on the close button and on a click on the backdrop. The video stops when it closes, and the
 * focus goes back to the button. The player mounts only while the dialog is open. On the canvas
 * the button does not open it: a click selects the block.
 */
export function DialogVideo(props: DialogVideoProps) {
  const { attributes, className, poster, previewSrc, autoplay, main, playLabel, title, closeLabel, parts, style } = props
  const canvas = useCanvasMode() !== 'site'
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const preview = useRef<HTMLVideoElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const player = useRef<HTMLVideoElement>(null)

  // The silent loop with `autoplay` plays all the time, unless the visitor asks for less motion.
  // Without `autoplay` it plays on hover and focus, one at a time.
  useEffect(() => {
    const video = preview.current
    if (!video || !previewSrc || canvas) return
    if (!autoplay) return () => forgetHoverVideo(video)
    const motion = window.matchMedia(REDUCED_MOTION)
    const sync = () => {
      if (motion.matches) {
        video.pause()
        return
      }
      if (video.getAttribute('src') !== previewSrc) video.src = previewSrc
      video.muted = true
      video.play().catch(() => {})
    }
    sync()
    motion.addEventListener('change', sync)
    return () => motion.removeEventListener('change', sync)
  }, [autoplay, canvas, previewSrc])

  // Open: a modal dialog, the page does not scroll, the film plays with sound (the click allows it).
  useEffect(() => {
    const element = dialog.current
    if (!open || !element) return
    if (!element.open) element.showModal()
    const html = document.documentElement
    const overflow = html.style.overflow
    html.style.overflow = 'hidden'
    const video = player.current
    if (video) {
      video.focus()
      video.play().catch(() => {})
    }
    return () => {
      html.style.overflow = overflow
    }
  }, [open])

  const hoverStart = () => {
    const video = preview.current
    if (video && previewSrc && !autoplay && !canvas && !reducedMotion()) playHoverVideo(video, previewSrc)
  }
  const hoverStop = () => {
    const video = preview.current
    if (video && !autoplay) pauseHoverVideo(video)
  }
  const close = () => {
    player.current?.pause()
    dialog.current?.close()
  }

  const bare = !poster && !previewSrc
  const media = previewSrc ? (
    <video ref={preview} poster={poster} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} style={style} />
  ) : poster ? (
    // Lazy: the block's "Load first" preloads the poster itself (`Video`).
    <img src={poster} alt="" loading="lazy" decoding="async" style={style} />
  ) : null

  return (
    <div {...attributes} className={className}>
      <button
        ref={trigger}
        type="button"
        data-video-trigger=""
        data-video-bare={bare ? '' : undefined}
        aria-haspopup="dialog"
        aria-label={title ? `${playLabel}: ${title}` : undefined}
        onClick={() => {
          if (canvas) return
          hoverStop()
          setOpen(true)
        }}
        onPointerEnter={(event) => {
          if (hovers(event)) hoverStart()
        }}
        onPointerLeave={hoverStop}
        onFocus={hoverStart}
        onBlur={hoverStop}
      >
        {media}
        <span {...parts.play} data-video-play="">
          <PlayMark />
          {playLabel}
        </span>
      </button>
      {open && (
        // A click on the backdrop reaches the dialog itself. Escape closes it without a handler.
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Escape is the dialog's own key.
        <dialog
          ref={dialog}
          {...parts.dialog}
          data-video-dialog=""
          aria-label={title || playLabel}
          onClose={() => {
            player.current?.pause()
            setOpen(false)
            trigger.current?.focus()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget && outside(event.currentTarget, event)) close()
          }}
        >
          {main.kind === 'file' ? (
            <FilePlayer playerRef={player} main={main} poster={poster} />
          ) : (
            // oxlint-disable-next-line react/iframe-missing-sandbox -- cross-origin players need scripts and their own origin.
            <iframe
              src={main.embedUrl}
              title={title || main.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
          <button type="button" {...parts.close} data-video-close="" aria-label={closeLabel} onClick={close}>
            <CloseIcon className="" />
          </button>
        </dialog>
      )}
    </div>
  )
}

function FilePlayer({ playerRef, main, poster }: { playerRef: Ref<HTMLVideoElement>; main: { src: string; phoneSrc?: string }; poster?: string }) {
  const sources = videoSources(main.src, main.phoneSrc)
  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- the block has no caption track field yet.
    <video ref={playerRef} src={sources.length ? undefined : main.src} poster={poster} controls playsInline preload="auto">
      {sources.map((source) => (
        <source key={source.src} media={source.media} src={source.src} />
      ))}
    </video>
  )
}
