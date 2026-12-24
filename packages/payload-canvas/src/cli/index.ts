#!/usr/bin/env node
// `npx payload-canvas init` adds the builder to an existing Payload app.
// `npx payload-canvas doctor` checks a setup. A new site: `npx create-payload-canvas`.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { packageManagerOf, readApp, type PackageManager } from './app'
import { diagnose } from './doctor'
import { planInit } from './init'
import { TRANSFER_SKILL } from '../mcp/transferGuide'

const HELP = `payload-canvas <command>

  init                     Add the builder to the Payload app in this folder
    --collection <slug>    The collection to build pages in (default: pages)
    --site <group>         The route group of your site, when there are several
    --dry-run              Show what it would do, and change nothing
    --no-install           Do not install packages or generate files

  doctor                   Check the setup of the app in this folder

  skill                    Write the "transfer-page" skill for AI agents, which rebuild
                           a page from any platform on this site
    --dir <folder>         Where skills go (default: .claude/skills)

To start a new site: npx create-payload-canvas
`

const INSTALL: Record<PackageManager, string[]> = { pnpm: ['add'], npm: ['install'], yarn: ['add'], bun: ['add'] }
const EXEC: Record<PackageManager, string[]> = { pnpm: ['exec'], npm: ['exec', '--'], yarn: ['run'], bun: ['x'] }

/** Runs a package manager in the app. The arguments are package names and fixed words, never free text. */
function run(manager: PackageManager, args: string[], root: string): boolean {
  console.log(`\n$ ${manager} ${args.join(' ')}`)
  // On Windows the package managers are .cmd files, which need a shell.
  return spawnSync([manager, ...args].join(' '), { cwd: root, stdio: 'inherit', shell: true }).status === 0
}

/** `payload-canvas@^x.y.z` of the version that runs, so `npx payload-canvas@next init` installs that one. */
function ownSpec(): string {
  const manifest = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
  return `payload-canvas@${manifest.version}`
}

function init(root: string, options: { collection?: string; site?: string; dryRun: boolean; install: boolean }): number {
  const plan = planInit(readApp(root), options)
  console.log(options.dryRun ? 'This would change:\n' : '')
  for (const change of plan.changes) {
    if (!options.dryRun) {
      const file = path.join(root, change.file)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, change.content)
    }
    console.log(`  ${change.edit ? 'edit  ' : 'create'}  ${change.file}\n          ${change.about}`)
  }
  const manager = packageManagerOf(root)
  const packages = plan.packages.map((name) => (name === 'payload-canvas' ? ownSpec() : name))
  const commands = [
    ...(packages.length > 0 ? [[...INSTALL[manager], ...packages]] : []),
    [...EXEC[manager], 'payload', 'generate:importmap'],
    [...EXEC[manager], 'payload', 'generate:types'],
  ]
  let failed = false
  if (options.dryRun || !options.install) {
    console.log(`\nThen run:\n${commands.map((args) => `  ${manager} ${args.join(' ')}`).join('\n')}`)
  } else {
    for (const args of commands) {
      if (failed) console.log(`\nStill to run: ${manager} ${args.join(' ')}`)
      else if (!run(manager, args, root)) failed = true
    }
  }
  if (plan.manual.length > 0) {
    console.log(`\nTo do by hand (${plan.manual.length}):`)
    for (const [i, { title, text }] of plan.manual.entries()) console.log(`\n${i + 1}. ${title}\n${text.replace(/^(?=.)/gm, '   ')}`)
  }
  if (failed) {
    console.error('\nA command failed. The files are written; fix the problem above and run the rest.')
    return 1
  }
  if (!options.dryRun) {
    const collection = options.collection ?? 'pages'
    console.log(`\nDone. Start the app, make a document in ${collection} with a title and a slug, and click "Builder".\nCheck the setup any time with: npx payload-canvas doctor`)
  }
  return 0
}

function doctor(root: string): number {
  const findings = diagnose(readApp(root))
  for (const { level, problem, fix } of findings) console.log(`${level === 'error' ? 'Problem' : 'Warning'}: ${problem}\n  Fix: ${fix}\n`)
  const errors = findings.filter((finding) => finding.level === 'error').length
  console.log(findings.length === 0 ? 'No problems found.' : `${errors} ${errors === 1 ? 'problem' : 'problems'}, ${findings.length - errors} ${findings.length - errors === 1 ? 'warning' : 'warnings'}.`)
  return errors > 0 ? 1 : 0
}

/** Writes the skill file. A file that is there already is replaced only when it is ours. */
function skill(root: string, dir = '.claude/skills'): number {
  const file = path.join(root, dir, 'transfer-page', 'SKILL.md')
  if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes('Transfer a page into Payload Canvas')) {
    console.error(`${file} exists and is another skill. Choose another folder with --dir.`)
    return 1
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, TRANSFER_SKILL)
  console.log(`Wrote ${path.relative(root, file)}.\nConnect the agent to the site's MCP server, then ask: "Transfer https://example.com/about to this site."`)
  return 0
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      collection: { type: 'string' },
      site: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'no-install': { type: 'boolean', default: false },
      dir: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const [command] = positionals
  if (command === 'init' && !values.help) return init(process.cwd(), { collection: values.collection, site: values.site, dryRun: values['dry-run'], install: !values['no-install'] })
  if (command === 'doctor' && !values.help) return doctor(process.cwd())
  if (command === 'skill' && !values.help) return skill(process.cwd(), values.dir)
  console.log(HELP)
  return command && !values.help ? 1 : 0
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
