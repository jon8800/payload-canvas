import { defineBlock } from '../../core/blocks'
import type { BlockDefinition } from '../../core/types'
import { POPUP_CLASS_MAP, POPUP_LABELS } from '../client/popup'
import { classesOf, INTERACTIVE, labelsField, labelsHelp } from './shared'

export { POPUP_CLASS_MAP, POPUP_LABELS }

export const POPUP_BLOCK = 'popup'

/** The popup's inner elements that take classes, with the classes a new popup starts with. */
const POPUP_PARTS = {
  // The box fades and grows in when it opens (150 ms; not with reduced motion).
  panel: {
    label: 'Panel',
    defaultClassName:
      'w-[calc(100%-2rem)] max-w-lg rounded-xl p-8 shadow-xl backdrop:bg-black/60 ' +
      'transition-[opacity,scale] duration-150 ease-out starting:scale-95 starting:opacity-0 motion-reduce:transition-none',
  },
  close: { label: 'Close button', defaultClassName: 'absolute top-3 right-3 size-9 rounded-full' },
}

/** The options of a popup that opens by itself. */
const OPENS_ITSELF = { field: 'openWhen', equals: ['delay', 'scroll', 'leave'] }

const SLOTS = {
  // The trigger renders inside a <button>: links and controls inside it are invalid HTML.
  trigger: { label: 'Button', disallow: [...INTERACTIVE, POPUP_BLOCK, 'tabs'], styles: true, defaultClassName: 'inline-flex items-center gap-2' },
  content: { label: 'Content', styles: true, defaultClassName: 'flex flex-col gap-4' },
}

export function popupBlock(): BlockDefinition {
  return defineBlock({
    type: POPUP_BLOCK,
    label: 'Popup',
    description: 'A box over the page: a video, a photo or a form. It opens from a button, or by itself.',
    icon: 'popup',
    category: 'Interactive',
    fields: [
      {
        name: 'label',
        type: 'text',
        label: 'Name for screen readers',
        localized: true,
        admin: { placeholder: 'Empty: the first heading inside' },
      },
      {
        name: 'anchor',
        type: 'text',
        label: 'Open from links to #',
        admin: { placeholder: 'newsletter', custom: { builderContent: false } },
        custom: {
          ai: {
            description: 'Links to "#" plus this name open the popup too.',
          },
        },
      },
      {
        name: 'openWhen',
        type: 'select',
        label: 'Open by itself',
        defaultValue: 'never',
        options: [
          { label: 'No, only on a click', value: 'never' },
          { label: 'After some time', value: 'delay' },
          { label: 'After scrolling down', value: 'scroll' },
          { label: 'When the visitor is about to leave', value: 'leave' },
        ],
        admin: {
          description: 'It never opens by itself in the editor, over another box, or while the visitor types.',
        },
      },
      { name: 'openSeconds', type: 'number', label: 'Seconds on the page', defaultValue: 10, min: 0, max: 3600, admin: { custom: { builderCondition: { field: 'openWhen', equals: 'delay' } } } },
      { name: 'openPercent', type: 'number', label: 'How far down the page (%)', defaultValue: 50, min: 1, max: 100, admin: { custom: { builderCondition: { field: 'openWhen', equals: 'scroll' } } } },
      {
        name: 'openRepeat',
        type: 'select',
        label: 'Show it again',
        defaultValue: 'days',
        options: [
          { label: 'After some days', value: 'days' },
          { label: 'On the next visit', value: 'visit' },
          { label: 'On every page view', value: 'always' },
          { label: 'Never', value: 'never' },
        ],
        admin: { description: 'After a visitor sends a form in the popup, it never opens by itself again.', custom: { builderCondition: OPENS_ITSELF } },
      },
      { name: 'openDays', type: 'number', label: 'Days until then', defaultValue: 7, min: 1, max: 365, admin: { custom: { builderCondition: { all: [OPENS_ITSELF, { field: 'openRepeat', equals: 'days' }] } } } },
      {
        name: 'openPages',
        type: 'textarea',
        label: 'Only on these pages',
        admin: {
          rows: 3,
          placeholder: '/pricing\n/blog/*\n!/blog/news',
          description: 'One address per line. * stands for anything, ! leaves a page out. Empty: every page that has this popup (put it in the footer to have it on the whole site).',
          custom: { builderCondition: OPENS_ITSELF, builderContent: false },
        },
      },
      labelsField(POPUP_LABELS, { closeLabel: 'Close button' }),
    ],
    slots: SLOTS,
    parts: POPUP_PARTS,
    classes: classesOf(POPUP_CLASS_MAP),
    ai: {
      description:
        'A button that opens a popup (a native modal <dialog>). The "trigger" slot is what the visitor clicks: a text, an ' +
        'icon or a small image (no links or buttons: it renders inside a <button>). The "content" slot is the popup. The ' +
        'dialog keeps the focus inside, Escape, the close button and a click outside close it, and the page does not ' +
        'scroll while it is open. The content stays in the HTML. "anchor": links to "#<anchor>" on the page also open it ' +
        '(the trigger may then be empty). "label": the name for screen readers; empty, the first heading in the content ' +
        'names it. "openWhen": the popup also opens by itself: "delay" (after "openSeconds"), "scroll" (after "openPercent" of the page) or "leave" ' +
        '(the pointer leaves the window at the top; on phones a quick scroll up). "openRepeat" and "openDays" say when a visitor sees it again, "openPages" ' +
        'limits it to pages ("/blog/*", one per line, "!" leaves out). Leave the trigger empty for a popup without a button. Style with "partClassName": "trigger" (the button), "panel" (the dialog box; "backdrop:" classes colour ' +
        'the backdrop, e.g. "backdrop:bg-black/60"), "close" (the close button, placed absolutely in the panel) and ' +
        '"content". For a photo that opens large: a small image in "trigger" and the large image in "content" ' +
        '(panel "max-w-5xl p-0", content "gap-0"). On the canvas a click on the trigger, or selecting the popup or a block inside, ' +
        'opens it over the page; its blocks stay editable.' +
        labelsHelp(POPUP_LABELS),
      example: {
        type: POPUP_BLOCK,
        props: { anchor: 'newsletter' },
        partClassName: {
          trigger: 'inline-flex items-center gap-2 rounded-md border px-4 py-2',
          content: SLOTS.content.defaultClassName,
          panel: POPUP_PARTS.panel.defaultClassName,
          close: POPUP_PARTS.close.defaultClassName,
        },
        slots: {
          trigger: [{ id: 'b_example_1', type: 'text', props: { text: 'Get the newsletter' } }],
          content: [
            { id: 'b_example_2', type: 'heading', props: { text: 'Stay in touch', level: '2' }, className: 'text-2xl font-semibold' },
            { id: 'b_example_3', type: 'text', props: { text: 'One email a month. No spam.' } },
          ],
        },
      },
    },
  })
}
