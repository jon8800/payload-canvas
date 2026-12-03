// `pnpm payload canvas:upgrade [write] [collections=a,b] [versions=all|latest|none]`
// Runs every block's `upgrade` on every stored layout (see `upgradeStoredLayouts`).
import type { SanitizedConfig } from 'payload'

import { runMaintenance, UPGRADE_COMMAND } from '../cli'

export function script(config: SanitizedConfig): Promise<void> {
  return runMaintenance(UPGRADE_COMMAND, config)
}
