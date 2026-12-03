import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../../blocks'
import { validateLayout } from '../../core/validate'
import type { BlockComponentProps } from '../render/types'
import { mountDom } from './builtins/dom.test-data'
import { currentHoverVideo, playHoverVideo } from './hoverVideos'
import { blockFocal, focalStyle } from './Image'
import { Image } from './Image'
import { previewSrcOf, Video } from './Video'
import { DialogVideo, HoverVideo, type DialogVideoProps } from './VideoModes'
import { playbackOf, VIDEO_CSS } from './videoPlayback'

const doc = (url: string, extra: Record<string, unknown> = {}) => ({ id: 1, url, ...extra })

function videoInput(props: Record<string, unknown>, extra: Partial<BlockComponentProps> = {}): BlockComponentProps {
  return {
    block: { id: 'v', type: 'video' },
    props,
    className: 'aspect-video',
    slots: {},
    attributes: {},
    partAttributes: { play: { className: 'px-4 builder-css' }, dialog: { className: 'max-w-5xl builder-css' }, close: { className: 'top-2 builder-css' } },
    mode: 'site',
    ...extra,
  }
}

/** The element `Video` hands to its lazy client part, with its plain-data props. */
function modeElement(props: Record<string, unknown>, extra?: Partial<BlockComponentProps>): ReactElement<Record<string, unknown>> {
  const out = Video(videoInput(props, extra)) as ReactElement<{ children: ReactNode }>
  const children = Children.toArray(out.props.children).filter(isValidElement) as ReactElement<Record<string, unknown>>[]
  assert.equal(children.length, 2, 'the style tag and the mode component')
  return children[1]
}

const dialogProps = (extra: Partial<DialogVideoProps> = {}): DialogVideoProps => ({
  attributes: {},
  className: 'aspect-video',
  poster: '/still.jpg',
  autoplay: false,
  main: { kind: 'file', src: '/film.mp4' },
  playLabel: 'Watch with sound',
  title: 'Yakr',
  closeLabel: 'Close video',
  parts: { play: { className: 'px-4' }, dialog: { className: 'max-w-5xl' }, close: { className: 'top-2' } },
  ...extra,
})

describe('video playback modes: the block', () => {
  it('reads the mode, inline by default', () => {
    assert.equal(playbackOf({}), 'inline')
    assert.equal(playbackOf({ playback: 'hover' }), 'hover')
    assert.equal(playbackOf({ playback: 'dialog' }), 'dialog')
    assert.equal(playbackOf({ playback: 'other' }), 'inline')
  })

  it('has the new fields, JSON safe, and a dialog layout validates', () => {
    const blocks = defaultBlocks()
    const video = blocks.find((b) => b.type === 'video')!
    const names = video.fields.map((f) => ('name' in f ? f.name : ''))
    for (const name of ['playback', 'previewVideo', 'previewUrl', 'playLabel', 'title', 'closeLabel', 'focal']) assert.ok(names.includes(name), name)
    assert.deepEqual(Object.keys(video.parts ?? {}), ['play', 'dialog', 'close'])
    assert.ok(blocks.find((b) => b.type === 'image')!.fields.some((f) => 'name' in f && f.name === 'focal'))
    assert.deepStrictEqual(JSON.parse(JSON.stringify(blocks)), blocks)
    const layout = {
      version: 1,
      blocks: [
        { id: 'v', type: 'video', props: { playback: 'dialog', source: 'url', url: '/film.mp4', previewUrl: '/loop.mp4', playLabel: 'Watch', focal: { x: 30, y: 40 } }, partClassName: { play: 'px-4', dialog: 'backdrop:bg-black/80' } },
        { id: 'i', type: 'image', props: { focal: { x: 10, y: 90 } } },
      ],
    }
    assert.deepEqual(validateLayout(layout, blocks), [])
  })

  it('takes the silent loop from an upload or a file link, never from a player link', () => {
    assert.equal(previewSrcOf({ previewVideo: doc('/a.mp4') }), '/a.mp4')
    assert.equal(previewSrcOf({ previewUrl: '/b.mp4' }), '/b.mp4')
    assert.equal(previewSrcOf({ previewUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' }), undefined)
    assert.equal(previewSrcOf({}), undefined)
  })

  it('hover: hands the loop (else the video) and the poster to the hover part', () => {
    const el = modeElement({ playback: 'hover', video: doc('/film.mp4'), poster: doc('/still.jpg'), previewVideo: doc('/loop.mp4') })
    assert.equal(el.props.src, '/loop.mp4')
    assert.equal(el.props.poster, '/still.jpg')
    assert.equal(modeElement({ playback: 'hover', video: doc('/film.mp4') }).props.src, '/film.mp4')
  })

  it('hover: a YouTube link without a loop plays in the page', () => {
    const html = renderToStaticMarkup(createElement(Video, videoInput({ playback: 'hover', source: 'url', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' })))
    assert.match(html, /^<iframe/)
  })

  it('dialog: a file, its phone copy, the labels and the part classes', () => {
    const el = modeElement({ playback: 'dialog', video: doc('/film.mp4'), phoneVideo: doc('/phone.mp4'), poster: doc('/still.jpg', { focalX: 20, focalY: 30 }), title: 'Yakr', autoplay: true })
    assert.deepEqual(el.props.main, { kind: 'file', src: '/film.mp4', phoneSrc: '/phone.mp4' })
    assert.equal(el.props.playLabel, 'Play video')
    assert.equal(el.props.closeLabel, 'Close video')
    assert.equal(el.props.title, 'Yakr')
    assert.equal(el.props.autoplay, true)
    assert.deepEqual(el.props.style, { objectPosition: '20% 30%' })
    assert.deepEqual((el.props.parts as DialogVideoProps['parts']).dialog, { className: 'max-w-5xl builder-css' })
  })

  it('dialog: a YouTube link plays in the dialog with sound and controls', () => {
    const el = modeElement({ playback: 'dialog', source: 'url', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' })
    const main = el.props.main as { kind: string; embedUrl: string }
    assert.equal(main.kind, 'embed')
    assert.match(main.embedUrl, /autoplay=1/)
    assert.doesNotMatch(main.embedUrl, /mute=1/)
  })

  it('the default look gives every rule no specificity, so classes win', () => {
    for (const rule of VIDEO_CSS.split('\n')) assert.match(rule, /^:where\(/)
  })
})

describe('focal point per placement', () => {
  it('reads a valid point only', () => {
    assert.deepEqual(blockFocal({ x: 0, y: 100 }), { x: 0, y: 100 })
    assert.equal(blockFocal({ x: 120, y: 3 }), undefined)
    assert.equal(blockFocal({ x: 3 }), undefined)
    assert.equal(blockFocal(null), undefined)
  })

  it('the block’s point wins over the media’s, also over 50/50', () => {
    assert.deepEqual(focalStyle({ focalX: 20, focalY: 30 }, { x: 70, y: 10 }), { objectPosition: '70% 10%' })
    assert.deepEqual(focalStyle({ focalX: 50, focalY: 50 }, { x: 50, y: 50 }), { objectPosition: '50% 50%' })
    assert.deepEqual(focalStyle({ focalX: 20, focalY: 30 }, null), { objectPosition: '20% 30%' })
  })

  it('reaches the image and the video', () => {
    const image = renderToStaticMarkup(createElement(Image, { ...videoInput({ image: doc('/p.jpg', { focalX: 20, focalY: 30 }), focal: { x: 80, y: 25 } }), block: { id: 'i', type: 'image' } }))
    assert.match(image, /style="object-position:80% 25%"/)
    const video = renderToStaticMarkup(createElement(Video, videoInput({ video: doc('/f.mp4'), poster: doc('/s.jpg'), focal: { x: 10, y: 90 } })))
    assert.match(video, /style="object-position:10% 90%"/)
  })
})

/** A pointerenter event of the happy-dom window. */
const pointer = (win: Window, pointerType: string) => new (win as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent('pointerenter', { pointerType })

const card = (src: string) => createElement('a', { href: `/${src}` }, createElement(HoverVideo, { attributes: {}, poster: '/s.jpg', src }))

const fake = () => {
  let src: string | null = null
  const video = {
    paused: false,
    getAttribute: () => src,
    removeAttribute: () => (src = null),
    load() {},
    pause() {
      video.paused = true
    },
    play: () => Promise.resolve(),
    set src(value: string) {
      src = value
    },
    muted: false,
  }
  return video as unknown as HTMLVideoElement & { paused: boolean }
}

describe('video playback modes: the client parts', () => {
  it('dialog: the server HTML is the button with the poster and the play label, no dialog yet', () => {
    const html = renderToStaticMarkup(createElement(DialogVideo, dialogProps({ style: { objectPosition: '20% 30%' } })))
    assert.match(html, /^<div class="aspect-video"><button type="button" data-video-trigger="" aria-haspopup="dialog" aria-label="Watch with sound: Yakr">/)
    assert.match(html, /<img src="\/still.jpg" alt="" loading="lazy" decoding="async" style="object-position:20% 30%"\/>/)
    assert.match(html, /<span class="px-4" data-video-play=""><svg[^>]*>.*<\/svg>Watch with sound<\/span><\/button><\/div>$/)
    assert.doesNotMatch(html, /<dialog/)
  })

  it('dialog: without a poster or loop it is a plain button', () => {
    const html = renderToStaticMarkup(createElement(DialogVideo, dialogProps({ poster: undefined, title: undefined })))
    assert.match(html, /data-video-bare=""/)
    assert.doesNotMatch(html, /<img|<video/)
    assert.doesNotMatch(html, /aria-label=/)
  })

  it('dialog: a click opens it with the player, the close button closes it, and the focus returns', async (t) => {
    const dom = await mountDom(t)
    const played: string[] = []
    const proto = (dom.window as unknown as { HTMLMediaElement: { prototype: HTMLMediaElement } }).HTMLMediaElement.prototype
    proto.play = function play(this: HTMLMediaElement) {
      played.push(this.getAttribute('src') ?? '')
      return Promise.resolve()
    }
    await dom.render(createElement(DialogVideo, dialogProps()))
    const button = dom.container.querySelector<HTMLButtonElement>('[data-video-trigger]')!
    await dom.run(() => button.click())
    const dialog = dom.container.querySelector('dialog')!
    assert.ok(dialog)
    assert.equal(dialog.getAttribute('aria-label'), 'Yakr')
    assert.equal(dialog.className, 'max-w-5xl')
    assert.equal(dialog.querySelector('video')?.getAttribute('src'), '/film.mp4')
    assert.ok(dialog.querySelector('video')?.hasAttribute('controls'))
    assert.deepEqual(played, ['/film.mp4'])
    const close = dialog.querySelector<HTMLButtonElement>('[data-video-close]')!
    assert.equal(close.getAttribute('aria-label'), 'Close video')
    await dom.run(() => close.click())
    await dom.run(() => {})
    assert.equal(dom.container.querySelector('dialog'), null)
    assert.equal(dom.window.document.activeElement, button)
  })

  it('dialog: a YouTube player mounts only while it is open', async (t) => {
    const dom = await mountDom(t)
    await dom.render(createElement(DialogVideo, dialogProps({ main: { kind: 'embed', embedUrl: 'https://www.youtube-nocookie.com/embed/x?autoplay=1', title: 'YouTube video' } })))
    assert.equal(dom.container.querySelector('iframe'), null)
    await dom.run(() => dom.container.querySelector<HTMLButtonElement>('[data-video-trigger]')!.click())
    assert.equal(dom.container.querySelector('iframe')?.getAttribute('title'), 'Yakr')
  })

  it('hover: loads no file until the pointer comes, plays muted, and one at a time', async (t) => {
    const dom = await mountDom(t)
    const proto = (dom.window as unknown as { HTMLMediaElement: { prototype: HTMLMediaElement } }).HTMLMediaElement.prototype
    proto.play = () => Promise.resolve()
    await dom.render(createElement('div', null, card('/one.mp4'), card('/two.mp4')))
    const [one, two] = [...dom.container.querySelectorAll('video')]
    assert.equal(one.getAttribute('src'), null)
    assert.equal(one.getAttribute('preload'), 'none')
    assert.equal(one.getAttribute('aria-hidden'), 'true')
    const links = dom.container.querySelectorAll('a')
    await dom.run(() => links[0].dispatchEvent(pointer(dom.window, 'mouse')))
    assert.equal(one.getAttribute('src'), '/one.mp4')
    assert.equal(currentHoverVideo(), one)
    await dom.run(() => links[1].dispatchEvent(new (dom.window as unknown as { FocusEvent: typeof FocusEvent }).FocusEvent('focusin', { bubbles: true })))
    assert.equal(two.getAttribute('src'), '/two.mp4')
    // The first one dropped its file, so only one video download stays open.
    assert.equal(one.getAttribute('src'), null)
    // A touch has no hover.
    await dom.run(() => links[0].dispatchEvent(pointer(dom.window, 'touch')))
    assert.equal(currentHoverVideo(), two)
  })

  it('hover: never plays for a visitor who asks for less motion', async (t) => {
    const dom = await mountDom(t)
    const win = dom.window as unknown as { matchMedia: (q: string) => { matches: boolean } }
    const original = win.matchMedia.bind(win)
    win.matchMedia = (query: string) => (query.includes('reduce') ? { ...original(query), matches: true } : original(query))
    await dom.render(createElement('a', { href: '/x' }, createElement(HoverVideo, { attributes: {}, src: '/calm.mp4' })))
    const link = dom.container.querySelector('a')!
    await dom.run(() => link.dispatchEvent(pointer(dom.window, 'mouse')))
    assert.equal(dom.container.querySelector('video')?.getAttribute('src'), null)
  })

  it('playHoverVideo stops the one before', () => {
    const a = fake()
    const b = fake()
    playHoverVideo(a, '/a.mp4')
    playHoverVideo(b, '/b.mp4')
    assert.equal(a.getAttribute('src'), null)
    assert.equal(b.getAttribute('src'), '/b.mp4')
    assert.equal(b.muted, true)
  })
})
