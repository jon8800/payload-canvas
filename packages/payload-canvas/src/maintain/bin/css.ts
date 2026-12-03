// `pnpm payload canvas:css [write] [force] [collections=a,b] [versions=all|latest|none]`
// Compiles the stored CSS of every layout again where it is out of date (see `recompileStoredCss`).
import type { SanitizedConfig } from 'payload'

import { CSS_COMMAND, runMaintenance } from '../cli'

export function script(config: SanitizedConfig): Promise<void> {
  return runMaintenance(CSS_COMMAND, config)
}
