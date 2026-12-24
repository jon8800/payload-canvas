# Animations

Editors and the AI can add motion to any block without code: an entrance when the block scrolls into view, hover and press effects, a scroll effect such as parallax, and a loop. The site plays them with the [`motion`](https://motion.dev) package (its DOM API). Animations are data, not classes.

## In the editor

- Select a block and open the **Motion** tab in the inspector (next to Content and Styles). It has five sections: **Entrance**, **Hover and press**, **Scroll**, **Loop** and **Scroll progress**. Pick a preset, then adjust its settings.
- **Preview** plays the block's animation once on the canvas. Picking a preset also plays it.
- The canvas shows every block at rest, so it never moves while you edit. **Play animations** (the icon button in the status bar under the canvas) plays the page as visitors see it: entrances on scroll, hover, parallax and loops.
- Layers marks animated blocks with a small icon. Its tooltip names the animations.
- **Copy styles** and **Paste styles** carry the animations with the classes. **Reset styles** removes classes only.
- Changes go through the normal operations, so undo and multiplayer work as for any edit.

## Data

A block stores its animations in `motion`. Every kind is optional. Times are milliseconds, distances pixels. `motion` is left out when it holds nothing.

```json
{
  "id": "b_cards",
  "type": "grid",
  "className": "grid grid-cols-3 gap-6",
  "motion": {
    "enter": { "preset": "fade-up", "stagger": 80 },
    "hover": { "preset": "lift" },
    "press": { "preset": "shrink" }
  }
}
```

| Kind | Presets | Settings (default) |
|---|---|---|
| `enter` | `fade`, `fade-up`, `fade-down`, `fade-left`, `fade-right`, `zoom-in`, `zoom-out`, `blur-in`, `wipe-up`, `wipe-down`, `wipe-left`, `wipe-right` | `duration` (600), `delay` (0), `easing` (`ease-out`, `ease-in-out`, `linear`, `spring`, `bouncy`), `distance` (24, fade-up/down/left/right), `trigger` (`view`, or `load` for the first section), `amount` in view 0-1 (0.2), `offset` px inside the window (0), `repeat` (false: once), `stagger` |
| `hover` | `lift`, `grow`, `tilt` | `distance` (lift, 4), `scale` (grow, 1.03), `angle` (tilt, 6) |
| `press` | `shrink` | `scale` (0.97) |
| `scroll` | `parallax`, `fade`, `zoom`, `recede` | `distance` (parallax, 60; negative moves with the scroll), `scale` (zoom start or recede end, 0.9) |
| `loop` | `float`, `pulse` | `duration` (3000 float, 1500 pulse), `distance` (float, 8), `scale` (pulse, 1.04) |
| `progress` | `contain`, `cover`, `enter`, `exit` (the range) | `name` (`--scroll-progress`), `start` and `end` px (0), `curve` (`linear`, `ease-in`, `ease-out`, `ease-in-out`). See [Scroll progress](#scroll-progress-and-the-sticky-runway). |

- **Stagger.** `enter.stagger` is the gap in milliseconds between children. The block itself stays still, and its direct child blocks play the entrance one after another. Use it on grids and lists of cards, and on Collection lists. A child's own entrance does not play there (its hover, press, scroll and loop do).
- **Stacked cards.** `scroll.recede` shrinks a card to `scale` and dims it to 70 % brightness while the next card scrolls over it. Give each card `sticky top-…` (and `origin-top` to shrink toward the top), and put `recede` on every card but the last. The effect follows the next sibling element from the window's bottom edge to its top edge, so `position: sticky` on the card does not stop it. A card with no next sibling does not recede.
- **Edits.** An `update` operation takes `motion` as a patch: each kind listed replaces that kind, `null` removes a kind, kinds left out stay, and `motion: null` removes all. The operations refuse unknown presets, unknown keys and values out of range, with a message that names the problem.
- The presets, limits and defaults live in `core/motion.ts` (`MOTION_SPECS`, `MOTION_PRESET_INFO`). The layout JSON Schema has the motion schema under `$defs.$motion`. The MCP tools and the assistant document it from the same source.

## On the site

- `RenderLayout` puts each animated block's settings on its root element: `data-motion` (JSON), plus `data-motion-item` on the children of a staggering block. Block components need nothing: the attributes come in `attributes`, which every component spreads on its root element.
- When a layout has motion, `RenderLayout` also renders `<MotionStyle blocks={layout.blocks} />` (a small `<style>` in the head, once per page) and `<MotionRuntime />` (a client component that renders nothing). Pages without motion get neither, and load no motion code.
- `MotionRuntime` loads the runtime as its own chunk (about 14 KB gzipped, Motion included) and starts it once per page, however many layouts render it. The runtime finds the elements, watches for new ones (client navigation, streaming), and drives them:
  - Entrances run on the Web Animations API (`animate` from `motion/mini`), so the browser runs them off the main thread. They animate only `opacity`, `transform`, `filter` and `clip-path`, then hand the element back to its classes. Nothing changes layout, so there is no layout shift.
  - Hover and press use Motion's `hover` and `press` gestures with short springs. Hover runs only on devices with a fine pointer. Press does not make a block focusable.
  - Scroll effects use Motion's `scroll`, which uses a native `ViewTimeline` where the browser has one. Scroll and loop effects use the separate `translate`, `scale` and `opacity` properties (and `filter` for the recede dim), so they add to the other effects. Where the browser has no `ViewTimeline`, Motion follows the scroll in JavaScript.
  - Loops pause while the block is out of view.
- **Entrances on load start at first paint.** An entrance with `trigger: "load"` plays in plain CSS: `MotionStyle` writes one rule per such block (it matches the block's `data-motion` value) with keyframes from the same preset data. It does not wait for JavaScript, so the block paints with the page. The runtime sees the CSS animation and leaves the block alone.
- **Entrances on scroll: no flash, and nothing hidden without JavaScript.** The style hides these blocks until the runtime takes them over, only under `@media (scripting: enabled) and (prefers-reduced-motion: no-preference)`. Visitors and crawlers without JavaScript see every block. The hiding is a 1.2-second CSS animation, so if the runtime never starts (a script error), the blocks show after 1.2 seconds.
- **Keep the largest element still.** Do not put an entrance on the page's main title or hero image: it is the page's Largest Contentful Paint. Animate the text and buttons around it. The starter's hero sections do this.
- **Reduced motion.** When the visitor's system asks for less motion (`prefers-reduced-motion: reduce`), nothing is hidden and blocks in the window at load show at once. Blocks further down fade in briefly as they scroll into view. Hover, press, parallax, zoom, recede and loops do not run. The scroll fade stays.

## Scroll progress and the sticky runway

A section that pins while the page scrolls past it (a picture that grows to full screen, a deck of cards, a row that moves sideways) needs two things: a tall box with a sticky part, and a number that says how far the scroll has come. The plugin has both (0.6.20). The look stays in classes.

**Scroll progress** (`motion.progress`) writes a number from 0 to 1 to a CSS custom property on the block while the page scrolls through a range. The block's children inherit it. Classes use it with a fallback:

```json
{ "type": "stack", "motion": { "progress": { "preset": "cover", "name": "--reveal", "curve": "ease-out" } },
  "slots": { "children": [{ "type": "image", "className": "scale-[calc(0.8+var(--reveal,0)*0.2)] opacity-[var(--reveal,1)]" }] } }
```

| Range (`preset`) | 0 when | 1 when |
| --- | --- | --- |
| `contain` | the block's top reaches the window's top | the block's bottom reaches the window's bottom (a block shorter than the window: while all of it is in view) |
| `cover` | the block's top reaches the window's bottom | the block's bottom reaches the window's top |
| `enter` | the block's top reaches the window's bottom | all of the block is in view |
| `exit` | the block's top reaches the window's top | all of the block has left |

- `start` and `end` move the start and the end by pixels of scroll (positive: later). `curve` bends the value: `ease-in-out` is slow at both ends.
- `name` is the custom property (default `--scroll-progress`). Give a progress block inside another one its own name, or it hides the outer value from its children.
- Before the runtime starts, and without JavaScript, the property is not set: write a fallback (`var(--scroll-progress,0)`). Tailwind adds the spaces around `-` and `+` inside `calc()` in arbitrary values, so `calc(1-var(--scroll-progress,0)*2)` works.
- **Reduced motion:** the value is 1, the readable end state, and nothing listens to the scroll.
- **Cost:** one `requestAnimationFrame` loop for all progress blocks of the page, and only while the page scrolls or resizes. A frame reads one rect per block near the window (an `IntersectionObserver` turns blocks half a window away on and off), first all reads, then all writes, and writes a value only when it changed. On a test page in Edge one block's read and write took about 2.6 µs.

**The Sticky scroll section** (`stickyRunway`, a built-in block) is the tall box. Its `children` slot sticks to the top of the window and is one window high, so its content stays on screen while the page scrolls the rest of the section. It always reports its progress: `contain` on `--scroll-progress`, or the block's own `motion.progress`.

- **Scroll length** (`length`: `150vh` to `500vh`, default `200vh`): how long the content stays pinned. A class on the block (`h-[340vh]`) sets any other height.
- **Sticky top** (`top`, for example `4rem` under a fixed header). The pinned part is the window height less the top.
- Style the pinned part with its part classes (**Style target** → **Pinned content**, `partClassName.children`), for example `flex items-center justify-center bg-muted`. The plugin's own defaults use `:where()`, so classes win.
- On the site it starts the motion runtime itself, so a page with a runway and no other animation still gets its progress.
- **Reduced motion:** the runway is as tall as its content and nothing is pinned. The progress is 1.

**In the editor.** The Motion tab's **Scroll progress** section sets the range, the property name, the curve, the start and the end. **Preview at** is a slider that shows the canvas at any point of the progress (it writes the value on the canvas only; nothing is saved). The canvas shows blocks at rest, so without a preview the fallbacks apply. **Play animations** under the canvas follows the real scroll of the canvas, pinned runways included.

### Example: a film that grows to full screen

Bear's `Scale` move (a film that grows from a card to full screen, with a title that rises away and a caption that comes in at the end) is a runway with three blocks in it. The starter app has it as the ready-made section **Film to full screen** (`apps/starter/src/data/sections/scaleFilm.ts`, category Scroll).

```json
{
  "type": "stickyRunway",
  "props": { "length": "300vh" },
  "partClassName": { "children": "bg-muted" },
  "slots": { "children": [
    { "type": "stack", "className": "absolute inset-x-0 top-0 z-10 pt-20 opacity-[calc(1-var(--scroll-progress,0)*2)] translate-y-[calc(var(--scroll-progress,0)*-12vh)]",
      "slots": { "children": [{ "type": "heading", "props": { "text": "Made in our studio", "level": "2" } }] } },
    { "type": "video", "props": { "source": "upload", "video": 12, "poster": 13, "autoplay": true, "muted": true, "loop": true, "decorative": true },
      "className": "absolute inset-0 size-full object-cover [clip-path:inset(calc((1-var(--scroll-progress,0))*34svh)_calc((1-var(--scroll-progress,0))*12vw)_calc((1-var(--scroll-progress,0))*6svh)_round_calc((1-var(--scroll-progress,0))*24px))]" },
    { "type": "stack", "className": "absolute bottom-6 left-6 z-10 rounded-2xl bg-background/90 p-6 opacity-[calc((var(--scroll-progress,0)-0.85)*6.67)]",
      "slots": { "children": [{ "type": "video", "props": { "playback": "dialog", "video": 14, "playLabel": "Watch with sound" } }] } }
  ] }
}
```

- The film fills the pinned part and is clipped to a card. The inset and the corner radius shrink to 0 as the progress grows, so the film never rescales or reflows.
- The title fades and rises in the first half (`1 - p * 2`). The caption fades in over the last 15 % (`(p - 0.85) * 6.67`; opacity clamps itself to 0 and 1).
- The other moves follow the same pattern: a deck of cards is a runway whose cards `translate-y` by `calc((1-var(--scroll-progress,0))*100%)` with `start` offsets per card (give each card its own progress `name`), a sideways rail is a runway whose row moves by `translate-x-[calc(var(--scroll-progress,0)*-60%)]`, and a split that holds one half still is a runway around that half.

## Custom components and renderers

- A custom block component spreads `attributes` on its root element, as before. That is all it needs.
- A component made with `fromPayloadComponent` gets the attributes on its class wrapper (`className: 'wrap'`, the default, for blocks with styles). Without a wrapper, they go on the component's first element after hydration, so an entrance above the fold can flash once on load. Keep the wrapper for animated blocks.
- Your own renderer: put `motionAttributes(block.motion, isStaggerChild)` (from `payload-canvas/core`) on each block's root element, and render `<MotionStyle blocks={layout.blocks} />` and `<MotionRuntime />` from `payload-canvas/react` once on pages with motion. Without `blocks`, entrances on load wait for the runtime like entrances on scroll. `startMotion()` and `previewMotion(element)` are exported for other setups.
- Parallax on an image inside a frame: give the frame `overflow-hidden` and a fixed height, and make the image taller than the frame (for example `h-[120%]`), so the moving image never shows an edge.
