import type { Block } from 'payload-canvas/core'
import { button, heading, image, slotted, stack, styles, text, type Action, defineSection } from './build'

export type ScaleFilmInput = {
  title: string
  caption: string
  action: Action
  /** A picture or a film still. A `video` block (autoplay, muted, loop, decorative) works the same way. */
  imageId: number | string
  alt: string
}

/** The progress inside the runway, with a fallback for the first paint and for no JavaScript. */
const P = 'var(--scroll-progress,0)'

/**
 * A picture that grows from a card to full screen while the page scrolls, built from the sticky
 * runway and its `--scroll-progress` (0 to 1) only: no custom block. The runway is three windows
 * tall; its pinned part holds the title, the picture and a caption.
 * - The picture fills the pinned part and is clipped to a card: the inset and the corner radius
 *   shrink to 0 as the progress grows (`clip-path`, so the picture never rescales or reflows).
 * - The title rises and fades in the first half.
 * - The caption fades in over the last 15 %.
 * Reduced motion: nothing is pinned and the progress is 1, so the picture shows full size.
 */
export const scaleFilm = defineSection<ScaleFilmInput>({
  name: 'Film to full screen',
  description: 'A picture or film that grows from a card to full screen while the page scrolls.',
  create: ({ title, caption, action, imageId, alt }) => {
    const card: Block = image(
      imageId,
      alt,
      'absolute inset-0 size-full object-cover ' +
        `[clip-path:inset(calc((1_-_${P})*34svh)_calc((1_-_${P})*12vw)_calc((1_-_${P})*6svh)_round_calc((1_-_${P})*24px))]`,
    )
    return {
      ...slotted('stickyRunway', { length: '300vh' }, undefined, {
        children: [
          stack('div', `absolute inset-x-0 top-0 z-10 px-5 pt-20 md:px-8 opacity-[calc(1_-_${P}*2)] translate-y-[calc(${P}*-12vh)]`, [
            heading(title, '2', 'mx-auto max-w-4xl text-center font-display text-4xl leading-[1.05] tracking-[-0.02em] md:text-6xl'),
          ]),
          card,
          stack('div', `absolute bottom-6 left-6 z-10 flex max-w-md flex-col items-start gap-4 rounded-2xl bg-background/90 p-6 opacity-[calc((${P}_-_0.85)*6.67)]`, [
            text(caption, 'text-lg leading-relaxed'),
            button(action, styles.buttonPrimary),
          ]),
        ],
      }),
      partClassName: { children: 'bg-muted' },
    }
  },
})
