/**
 * Editor-only styles: visible empty slots and dimmed hidden blocks. Never part of the site CSS.
 * Placeholders mix `currentColor` (the text colour where they sit), so they read on a light and on
 * a dark ground.
 */
export const EDITOR_CSS = `
[data-builder-root] { min-height: 100vh; display: flow-root; user-select: none; }
[data-slot-empty] {
  min-height: 48px;
  min-width: 48px;
  border: 1px dashed color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: repeating-linear-gradient(45deg, color-mix(in srgb, currentColor 5%, transparent) 0 6px, transparent 6px 12px);
}
/* An empty slot with a description: the description, centered. */
[data-slot-empty][data-slot-hint] { display: grid; place-items: center; padding: 8px; }
[data-slot-empty][data-slot-hint]::before {
  content: attr(data-slot-hint);
  font: 12px/1.4 system-ui, sans-serif;
  color: color-mix(in srgb, currentColor 70%, transparent);
  text-align: center;
  pointer-events: none;
}
[data-builder-hidden] { opacity: 0.35; }
/* Repeated collection list items (2nd, 3rd, …): shown dimmed, never selectable. A component's
   blocks are not selectable either (the component is), but they show as on the site. */
[data-builder-repeat] { pointer-events: none; }
[data-builder-repeat]:not([data-builder-component]):not([data-builder-repeat] [data-builder-repeat]) { opacity: 0.6; }
[data-builder-empty-page] { min-height: 240px; }
/* The layout inside the page frame: the same box the canvas root gives a layout without a frame.
   A frame that gives the box its own classes (\`<LayoutOutlet className>\`) styles it itself. */
[data-builder-layout]:not([class]) { display: flow-root; }
/* Fixed regions of the page frame: text and images edit in place, but they never drag. */
[data-builder-region] { user-select: none; }
/* Inline text editing. The admin overlay draws the editing outline. */
[data-builder-editing] { user-select: text; -webkit-user-select: text; cursor: text; outline: none; }
[data-builder-editing='lines'] { white-space: pre-wrap; }
[data-builder-editing][data-builder-blank]::before { content: attr(data-builder-hint); opacity: 0.4; pointer-events: none; }
/* Text that a double-click edits in place: a text cursor and a faint outline on hover. */
:is([data-builder-text], [data-builder-text-auto]):not([data-builder-editing]):hover {
  cursor: text;
  outline: 1px dashed color-mix(in srgb, currentColor 55%, transparent);
  outline-offset: 2px;
}
.builder-lx-underline { text-decoration: underline; }
.builder-lx-strike { text-decoration: line-through; }
.builder-lx-underline-strike { text-decoration: underline line-through; }
[data-builder-passthrough] {
  display: block;
  margin: 0.5em 0;
  padding: 6px 10px;
  border: 1px dashed color-mix(in srgb, currentColor 35%, transparent);
  border-radius: 4px;
  font: 12px/1.4 system-ui, sans-serif;
  opacity: 0.7;
  user-select: none;
}
span[data-builder-passthrough] { display: inline-block; margin: 0 2px; padding: 0 6px; }
/* Smooth drag mode: the dragged block hides while a lifted copy follows the pointer. */
[data-builder-drag-source] { opacity: 0 !important; }
/* Blocks rendered on the server: a placeholder while the first render loads, and a short dim
   (only when an update takes longer than 300 ms) while a newer one loads. */
[data-builder-server] {
  font: 12px/1.4 system-ui, sans-serif;
  color: color-mix(in srgb, currentColor 70%, transparent);
  border: 1px dashed color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
}
[data-builder-server='loading'] {
  min-height: 96px;
  background: linear-gradient(90deg, color-mix(in srgb, currentColor 4%, transparent) 25%, color-mix(in srgb, currentColor 10%, transparent) 50%, color-mix(in srgb, currentColor 4%, transparent) 75%) 0 0 / 200% 100%;
  animation: builder-server-loading 1.4s linear infinite;
}
[data-builder-server='error'] { color: rgb(180 30 30); border-color: rgb(180 30 30 / 0.5); }
[data-builder-loading] { opacity: 0.7; transition: opacity 0.2s ease 0.3s; }
@keyframes builder-server-loading { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { [data-builder-server='loading'] { animation: none; } }
`
