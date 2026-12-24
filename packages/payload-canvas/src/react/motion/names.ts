// Names the motion CSS (style.tsx, on the server) and the runtime (in the browser) share. A module
// of its own, so the browser does not load the CSS writer.

/**
 * The animation that hides a block until the runtime takes it over. When it ends (the runtime
 * never started: a script error, a blocked chunk), the block shows. The runtime reads the name.
 */
export const HIDE_ANIMATION = 'builder-motion-hide'
/** Name prefix of the CSS entrances of blocks that appear on page load. The runtime reads it. */
export const ENTER_ANIMATION_PREFIX = 'builder-motion-enter-'
