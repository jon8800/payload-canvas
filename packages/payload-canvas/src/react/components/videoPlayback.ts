// Pure rules of the video block, shared by the server component (`./Video`) and the small client
// component that starts an autoplaying video (`./AutoplayVideo`). No imports: a client module
// reaches this file.

/** The media query of a visitor who asks for less motion. */
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

export type VideoSettings = {
  autoplay: boolean
  loop: boolean
  muted: boolean
  controls: boolean
  /** Decoration only (a background): hidden from screen readers, no controls, no tab stop. */
  decorative: boolean
  /** Load first: the poster preloads with high fetch priority; a video the visitor starts gets `preload="auto"`. */
  priority: boolean
}

/** The block's props as settings. Defaults: everything off but `controls`. */
export function videoSettingsOf(props: Record<string, unknown>): VideoSettings {
  const decorative = props.decorative === true
  return {
    autoplay: props.autoplay === true,
    loop: props.loop === true,
    muted: props.muted === true,
    // A decorative video has no controls, whatever "Show controls" says.
    controls: props.controls !== false && !decorative,
    decorative,
    priority: props.priority === true,
  }
}

/**
 * True when an autoplaying video may play now: never on the editor's canvas (editing stays calm),
 * and never for a visitor who asks for less motion (the video shows its poster and stays paused).
 */
export function startsPlaying(args: { autoplay: boolean; canvas: boolean; reducedMotion: boolean }): boolean {
  return args.autoplay && !args.canvas && !args.reducedMotion
}

/** The `preload` attribute: the whole video for a video that loads first, else only its metadata. */
export function videoPreload(priority: boolean): 'auto' | 'metadata' {
  return priority ? 'auto' : 'metadata'
}

/** Screens up to 767 px wide (below Tailwind's `md`) load the phone video, when the block has one. */
export const PHONE_MEDIA = '(max-width: 767px)'

/** One `<source>` of a video. */
export type VideoSource = { src: string; media?: string }

/**
 * The `<source>` list of a video with a phone copy: the phone copy first, for narrow screens, then
 * the main file. Without a phone copy the list is empty and the `<video>` keeps its `src`.
 * The browser picks a source once, when the video loads; a later resize does not switch it.
 * A video that a visitor starts uses this list. An autoplaying video does not: see `videoSourceFor`.
 */
export function videoSources(src: string, phoneSrc?: string): VideoSource[] {
  return phoneSrc ? [{ src: phoneSrc, media: PHONE_MEDIA }, { src }] : []
}

/**
 * The one file an autoplaying video loads: the phone copy on a narrow screen (`PHONE_MEDIA`), else
 * the main file. The script sets it as the `src`, so the browser never fetches the other file. With
 * a `<source>` list a browser fetches both when it cannot play the first: it tries the next one.
 * A browser that cannot play the picked file keeps the poster. There is no second try: both files
 * usually have the same format, so the other file would fail too, after a second download.
 */
export function videoSourceFor(src: string, phoneSrc: string | undefined, phone: boolean): string {
  return phone && phoneSrc ? phoneSrc : src
}

/** The attributes that take a decorative video out of the accessibility tree and the tab order. */
export function decorativeAttributes(decorative: boolean): { 'aria-hidden'?: 'true'; tabIndex?: -1 } {
  return decorative ? { 'aria-hidden': 'true', tabIndex: -1 } : {}
}

/** How the video block plays: in the page, a silent loop on hover, or in a dialog with sound. */
export type VideoPlayback = 'inline' | 'hover' | 'dialog'

/** The block's `playback` prop. Anything else is `inline`. */
export function playbackOf(props: Record<string, unknown>): VideoPlayback {
  return props.playback === 'hover' || props.playback === 'dialog' ? props.playback : 'inline'
}

/**
 * Default look of the hover and dialog modes. `:where()` gives every rule no specificity, so any
 * class on the block or its parts wins. The block's box (`className`) sizes the picture.
 */
export const VIDEO_CSS = [
  ':where([data-video-trigger]){position:relative;display:block;width:100%;height:100%;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:inherit;cursor:pointer;overflow:hidden}',
  ':where([data-video-trigger])>:where(img,video){display:block;width:100%;height:100%;object-fit:cover}',
  ':where([data-video-play]){position:absolute;left:1rem;bottom:1rem;display:inline-flex;align-items:center;gap:.5rem;padding:.5rem 1rem;border-radius:999px;background:rgb(0 0 0/.65);color:#fff;font-size:.875rem;line-height:1.25}',
  ':where([data-video-trigger][data-video-bare]) :where([data-video-play]){position:static}',
  ':where([data-video-play-mark]){width:.75em;height:.75em;flex:none}',
  ':where(dialog[data-video-dialog]){width:min(100% - 2rem,80rem);max-width:none;max-height:none;margin:auto;padding:0;border:0;background:transparent;overflow:visible}',
  ':where(dialog[data-video-dialog])::backdrop{background:rgb(0 0 0/.85)}',
  ':where([data-video-dialog]) :where(video,iframe){display:block;width:100%;max-height:calc(100dvh - 8rem);background:#000}',
  ':where([data-video-dialog]) :where(iframe){aspect-ratio:16/9;height:auto;border:0}',
  ':where([data-video-close]){position:absolute;top:-3rem;right:0;display:grid;place-items:center;width:2.5rem;height:2.5rem;padding:0;border:0;border-radius:999px;background:rgb(255 255 255/.15);color:#fff;cursor:pointer}',
  ':where([data-video-close]) svg{width:1.25rem;height:1.25rem}',
].join('\n')
