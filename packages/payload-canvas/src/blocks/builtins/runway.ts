import { defineBlock } from '../../core/blocks'
import type { BlockDefinition } from '../../core/types'
import { RUNWAY_LENGTHS } from '../client/runway'

export { RUNWAY_CSS, RUNWAY_LENGTHS, RUNWAY_TOP } from '../client/runway'

export const RUNWAY_BLOCK = 'stickyRunway'

/**
 * A pinned runway: a tall block whose `children` slot sticks to the top of the window while the
 * page scrolls past it. The block writes its scroll progress (0 to 1, from its top at the window's
 * top to its bottom at the window's bottom) to `--scroll-progress`, so everything inside can use it
 * in classes.
 */
export function runwayBlock(): BlockDefinition {
  return defineBlock({
    type: RUNWAY_BLOCK,
    label: 'Sticky scroll section',
    description: 'A tall section whose content stays on screen while the page scrolls past it. Its blocks can animate with the scroll.',
    icon: 'runway',
    category: 'Layout',
    fields: [
      {
        name: 'length',
        type: 'select',
        label: 'Scroll length',
        defaultValue: '200vh',
        options: RUNWAY_LENGTHS.map((value) => ({ label: `${Number.parseFloat(value) / 100} window heights`, value })),
        admin: { description: 'How long the content stays on screen: the height of the section. A class such as h-[340vh] sets any other.' },
      },
      {
        name: 'top',
        type: 'text',
        label: 'Sticky top',
        admin: { placeholder: '0', description: 'Where the pinned content sticks, for example 4rem under a fixed header.' },
        custom: { ai: { description: 'A CSS length: 0, or a number with px, rem, em, vh, svh, dvh or %. Default 0.' } },
      },
    ],
    slots: {
      children: {
        label: 'Pinned content',
        styles: true,
        description: 'Everything here stays on screen while the section scrolls. Its blocks read --scroll-progress (0 to 1).',
      },
    },
    ai: {
      description:
        'A pinned runway. The block is "length" tall (default 200vh); its "children" slot is position: sticky at "top" and one window high, ' +
        'so its content stays on screen while the page scrolls the rest of the runway. While pinned, the block writes its scroll progress ' +
        '(0 at the start, 1 at the end) to the CSS custom property --scroll-progress; every block inside inherits it. Use it in arbitrary ' +
        'classes with a fallback, e.g. "scale-[calc(0.6+var(--scroll-progress,0)*0.4)]", "opacity-[calc(1-var(--scroll-progress,0)*2)]", ' +
        '"[clip-path:inset(calc((1-var(--scroll-progress,0))*20%)_round_24px)]". Set "motion.progress" on the runway to change the name, ' +
        'the curve ("ease-in-out") or the start and end. Style the pinned box with "partClassName": { "children": "flex items-center justify-center" }. ' +
        'Reduced motion: the runway is as tall as its content, nothing is pinned, and the progress is 1.',
      example: {
        type: RUNWAY_BLOCK,
        props: { length: '300vh' },
        partClassName: { children: 'flex items-center justify-center overflow-hidden' },
        slots: {
          children: [
            {
              id: 'b_example_1',
              type: 'image',
              className: 'h-full w-full object-cover [clip-path:inset(calc((1-var(--scroll-progress,0))*15%)_round_calc((1-var(--scroll-progress,0))*24px))]',
            },
          ],
        },
      },
    },
  })
}
