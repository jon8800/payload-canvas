# Design notes: larger ideas from the Bear review (December 2026)

An outside review of the plugin, done against the Bear Marketing site, asked for six larger features
(section 1 of that review). Each note gives the API shape, the effort, the risks and what it would
let a site delete.

Status (3 December 2026): note 5 and the two controls of note 4 shipped in 0.6.18, note 3 in 0.6.19,
note 1 in 0.6.20 (as a `progress` motion kind and a `stickyRunway` built-in; see the README). Notes 2
and the rest of 4 are not built.

Effort: S is a day or less, M is two to four days, L is a week or more.

## 1. Scroll progress and a sticky runway (review 1.1)

**Problem.** The motion runtime has enter, hover, press, loop and four scroll presets (`parallax`,
`fade`, `zoom`, `recede`). A section that pins while the page scrolls past it (a deck of cards, a
picture that grows to full screen, a rail that moves sideways) needs a custom block. Bear has 14
`move*` container blocks for this.

**API.**

- `block.motion.scroll.progress: { name?: string; range?: [start, end] }`. The runtime writes a
  number from 0 to 1 to a CSS custom property on the block (default `--scroll-progress`). `range`
  uses the CSS `view-timeline` words: `['entry 0%', 'exit 100%']`, `['contain 0%', 'contain 100%']`.
  Classes then use it: `scale-[calc(0.8+var(--scroll-progress)*0.2)]`.
- Use CSS scroll-driven animations (`animation-timeline: view()`) where the browser has them, and a
  `scroll` listener with one `requestAnimationFrame` per frame elsewhere. The runtime already loads
  only on pages with motion.
- A built-in `stickyRunway` block: a tall outer element (`runway`: `200vh`, `300vh`, or a class)
  and a `position: sticky` inner slot (`top` from a class). Its scroll progress is on the inner
  element, so the children read `--scroll-progress` without their own setting.
- A `motionPresets` plugin option for a site's own named presets: `{ id, label, kind, classes? }`.
  A preset is classes plus the progress variable, not code, so the canvas and MCP can show it.

**Effort.** M for the progress variable and the runway block. L with the canvas preview (the
editor must scroll a pinned section in the iframe and show the progress) and MCP tools.

**Risks.** Pinned sections in the canvas: the overlay measures blocks on scroll, so a pinned block
moves every frame (the measure cost on a large page). Reduced motion: progress must stop at a
readable state (1). Safari's support for `view-timeline` lags; the fallback listener must be
correct on its own.

**What a site could delete.** Most of Bear's `moveScale`, `moveStack` pinning and `moveRail`
sideways scroll, once the look of each card moves into classes.

## 2. Named theme modes (review 1.3)

**Problem.** Design variables have one alternate value, `darkValue`, under the `.dark` class. Bear
uses two tones under `data-tone="night"` and `data-tone="sand"`. The canvas cannot preview a tone.

**API.**

```ts
websiteBuilder({
  theme: {
    modes: [
      { id: 'night', label: 'Night', selector: ':root, [data-tone="night"]' },
      { id: 'sand', label: 'Sand', selector: '[data-tone="sand"]' },
    ],
  },
})
```

- Each variable stores `values: { [modeId]: string }`. `darkValue` stays as the `dark` mode, so no
  data changes for current sites: without `modes`, the plugin acts as one `dark` mode on `.dark`.
- `themeCss()` writes one rule per mode with its selector.
- The canvas toolbar gets a mode select that sets the attribute on the canvas `<html>`.
- A block attribute in the Advanced tab: **Mode** (writes `data-tone` or the mode's attribute) so a
  section can switch tone without a wrapper block.

**Effort.** M. The Theme global's admin UI (a column per mode) is most of it.

**Risks.** A migration of stored theme data if `darkValue` moves; keep reading it to avoid one.
Selectors are site input: validate them (no `{`, `}` or `;`) before they go into CSS.

**What a site could delete.** Bear's `toned` flag on `agencyPage` and part of `tones.css` (the
tokens would live in the Theme global).

## 3. Video playback modes and a focal point per placement (review 1.4)

**Problem.** The `video` block plays inline. Bear's `filmPlayer` shows a still, plays a silent loop
on hover, and opens the film with sound in a dialog. The `image` block takes its focal point from
the media document only, so one photo cannot have two crops.

**API.**

- `video.playback: 'inline' | 'hover' | 'dialog'` (default `inline`).
  - `hover`: the poster, and a silent loop (`loop`, an upload or a URL) that plays on pointer hover
    and on keyboard focus. Reduced motion: no loop.
  - `dialog`: the poster (or the loop) with a play button; a click opens a native `<dialog>` with the
    main video, sound on, controls on. Escape and the close button close it and pause it.
- `image.focal` and `video.focal`: `{ x, y }` in percent, optional. Set: it wins over the media's
  focal point. The inspector edits it with a click on the picture (the same control as Payload's
  focal point).

**Effort.** M for `dialog` and `hover` with tests; S for the per-placement focal point.

**Risks.** The dialog's JavaScript must load only on pages that use it (the plugin already splits
client code per block). Autoplay rules (`muted` for the hover loop). The focal point needs an
upgrade note: existing `object-position` classes still win over the media's 50/50 default, not
over a value set on the block.

**What a site could delete.** Bear's `filmPlayer` for most of its four looks (each look becomes
classes), and the custom `focus` fields.

## 4. More Styles panel variants (review 1.5)

**Problem.** The Styles panel reads mobile-first breakpoints and three states. `max-md:`, container
queries (`@md:`), `group-hover:` and `data-[…]:` classes land in the Classes field as text.
`object-position` and `backdrop-blur` have no control.

**API.**

- Controls: `object-position` (a 3 x 3 grid and an arbitrary value), `backdrop-blur` (a scale), in
  Effects. Small, no new concepts.
- Variants: a second row in the breakpoint bar: **Up to** (`max-sm`, `max-md`, …). The parsed
  variant gets `direction: 'up' | 'down'`.
- Container queries: a **Container** toggle on a block (`@container`), then `@sm` … `@2xl` in the
  breakpoint bar for its children. Needs the parent's container state, which the panel does not
  read today.
- `group-hover`: a **Parent hover** state, only when a parent has the `group` class.

**Effort.** S for the two controls. M for `max-*`. L for container queries and `group-*` (the
panel must know the ancestors).

**Risks.** The class parser is the contract for every control. A change there can drop classes
when a block is edited. Each new variant needs round-trip tests: parse, edit, write, parse.

## 5. `extendBlock` and button icons (review 1.6)

**Problem.** A site that adds one field to a built-in block maps over `defaultBlocks()` by hand.
Bear does this for the button's arrow. A link has no way to carry data attributes.

**API.**

```ts
import { extendBlock } from 'payload-canvas/blocks'

const blocks = extendBlock(defaultBlocks(), 'button', (def) => ({
  ...def,
  fields: [...def.fields, { name: 'arrow', type: 'checkbox', label: 'Arrow' }],
}))
```

- `extendBlock(list, type, patch)` returns a new list; it throws when `type` is missing, so a
  rename in the plugin shows at once.
- `defaultBlocks({ button: { icons: ICON_NAMES } })`: an optional `icon` and `iconPosition`
  (`start` or `end`) on the button, rendered with the `icon` block's set. The icon sits in an
  element with the part name `icon`, so classes style it.
- Data attributes: `block.attrs.data` (`{ [name]: string }`, names limited to `data-[a-z0-9-]+`),
  edited in the Advanced tab next to `id` and `aria-label`. A site's own link component can read
  them, for example to start a shared-element transition.

**Effort.** S for `extendBlock`. S for the icon. S to M for data attributes (validation, MCP).

**Risks.** Low. `extendBlock` must keep the definition's `upgrade`, `parts` and `ai` notes.

## Order I would build them in

1. `extendBlock` and the two Styles controls: small, and they remove workarounds at once.
2. Named theme modes: Bear's tones are its whole palette.
3. Scroll progress and the runway block: the biggest gain, and the most work.
4. Video playback modes.
