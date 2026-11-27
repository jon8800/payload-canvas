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
 * a `<source>` list a browser can fetch both: it tries the next source when the first one fails.
 */
export function videoSourceFor(src: string, phoneSrc: string | undefined, phone: boolean): string {
  return phone && phoneSrc ? phoneSrc : src
}

/**
 * The file to try after `failed` could not play: the main file, once. `undefined` when the main
 * file itself failed (nothing is left to try, the video keeps its poster).
 */
export function videoFallback(failed: string, src: string): string | undefined {
  return failed === src ? undefined : src
}

/** The attributes that take a decorative video out of the accessibility tree and the tab order. */
export function decorativeAttributes(decorative: boolean): { 'aria-hidden'?: 'true'; tabIndex?: -1 } {
  return decorative ? { 'aria-hidden': 'true', tabIndex: -1 } : {}
}
