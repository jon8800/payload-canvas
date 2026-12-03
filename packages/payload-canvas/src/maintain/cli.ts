// The Payload CLI commands the plugin adds (`config.bin`): `payload canvas:upgrade` and
// `payload canvas:css`. Each command's script file (./bin/*.ts) calls `runMaintenance`.
// Server only: Payload's CLI imports the script and calls its `script(config)` export.

import { getPayload, type SanitizedConfig } from 'payload'

import { CSS_COMMAND, UPGRADE_COMMAND } from './commands'
import { formatStoredLayoutsReport, recompileStoredCss, upgradeStoredLayouts, type StoredLayoutsOptions } from './index'

export { CSS_COMMAND, UPGRADE_COMMAND }

export type MaintenanceArgs = {
  write: boolean
  force: boolean
  collections?: string[]
  versions?: StoredLayoutsOptions['versions']
}

/**
 * The words after the command: `write` (or `--write`) writes, `force` (or `--force`) compiles every
 * layout, `collections=pages,posts` and `versions=all|latest|none` narrow the run. Plain words
 * work with every package manager; `pnpm payload run` drops `--flags`.
 */
export function parseMaintenanceArgs(words: readonly string[]): MaintenanceArgs {
  const flag = (name: string) => words.some((word) => word.replace(/^--/, '') === name)
  const value = (name: string) => {
    const word = words.find((w) => w.replace(/^--/, '').startsWith(`${name}=`))
    return word ? word.slice(word.indexOf('=') + 1) : undefined
  }
  const collections = value('collections')
    ?.split(',')
    .map((slug) => slug.trim())
    .filter(Boolean)
  const versions = value('versions')
  if (versions !== undefined && versions !== 'all' && versions !== 'latest' && versions !== 'none') {
    throw new Error(`versions=${versions}: use all, latest or none.`)
  }
  return {
    write: flag('write'),
    force: flag('force'),
    ...(collections?.length ? { collections } : {}),
    ...(versions ? { versions } : {}),
  }
}

/** The words after `command` in the process arguments. */
function wordsAfter(command: string): string[] {
  const at = process.argv.indexOf(command)
  return at === -1 ? process.argv.slice(2) : process.argv.slice(at + 1)
}

/** Runs one command with a started Payload, prints the report, and ends the process. */
export async function runMaintenance(command: typeof UPGRADE_COMMAND | typeof CSS_COMMAND, config: SanitizedConfig): Promise<void> {
  let code = 0
  try {
    const args = parseMaintenanceArgs(wordsAfter(command))
    const payload = await getPayload({ config })
    const options = { dryRun: !args.write, collections: args.collections, versions: args.versions }
    const report = command === UPGRADE_COMMAND ? await upgradeStoredLayouts(payload, options) : await recompileStoredCss(payload, { ...options, force: args.force })
    console.log(formatStoredLayoutsReport(report))
    if (report.errors.length > 0) code = 1
  } catch (error) {
    console.error(`${command} failed:`, error instanceof Error ? error.message : error)
    code = 1
  }
  // The database pool keeps the process alive.
  process.exit(code)
}
