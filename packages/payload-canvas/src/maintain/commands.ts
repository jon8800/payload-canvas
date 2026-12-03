// The Payload CLI commands of the plugin, by key, with the package entry of each script. Shared by
// the plugin (which adds them to `config.bin`) and the scripts. No imports: the plugin loads this.

/** `pnpm payload canvas:upgrade`: runs every block's `upgrade` on every stored layout. */
export const UPGRADE_COMMAND = 'canvas:upgrade'
/** `pnpm payload canvas:css`: compiles the stored CSS of every layout again where it is out of date. */
export const CSS_COMMAND = 'canvas:css'

/** Each command and the package export of its script (`payload-canvas/bin/<name>`). */
export const MAINTENANCE_COMMANDS = [
  { key: UPGRADE_COMMAND, script: 'upgrade' },
  { key: CSS_COMMAND, script: 'css' },
] as const
