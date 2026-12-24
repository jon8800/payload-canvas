// What `init` and `doctor` know about the app they run in, read from its files. Paths are relative
// to the app folder, with `/`.

import fs from 'node:fs'
import path from 'node:path'

export type App = {
  root: string
  packageJson: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  /** Every source file (`src`, `app` and the config files in the app folder). */
  files: string[]
  read: (file: string) => string
}

const SKIP = new Set(['node_modules', '.next', '.git', 'dist', 'build', 'coverage', 'public'])
const SOURCE = /\.(tsx?|jsx?|mjs|cjs|css)$/

function walk(root: string, folder: string, out: string[]): void {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const file = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) walk(root, file, out)
    } else if (SOURCE.test(entry.name)) out.push(file)
  }
}

export function readApp(root: string): App {
  const manifest = path.join(root, 'package.json')
  if (!fs.existsSync(manifest)) throw new Error('There is no package.json here. Run the command in the folder of your Payload app.')
  const files: string[] = []
  walk(root, '', files)
  return {
    root,
    packageJson: JSON.parse(fs.readFileSync(manifest, 'utf8')) as App['packageJson'],
    files: files.toSorted(),
    read: (file) => fs.readFileSync(path.join(root, file), 'utf8'),
  }
}

export const hasPackage = (app: App, name: string): boolean => Boolean(app.packageJson.dependencies?.[name] ?? app.packageJson.devDependencies?.[name])

/** The Payload config: `src/payload.config.ts` in the templates. */
export const payloadConfigOf = (app: App): string | null => app.files.find((file) => /(^|\/)payload\.config\.(ts|js|mjs)$/.test(file)) ?? null

/** The App Router folder: `src/app` or `app`. */
export function appFolderOf(app: App): string | null {
  return ['src/app', 'app'].find((folder) => app.files.some((file) => file.startsWith(`${folder}/`))) ?? null
}

/** Route groups with a root layout of their own, without Payload's admin and the canvas. */
export function siteGroupsOf(app: App, appFolder: string): string[] {
  return app.files
    .map((file) => new RegExp(`^${appFolder}/(\\([^/]+\\))/layout\\.(tsx|jsx|js)$`).exec(file)?.[1])
    .filter((group): group is string => Boolean(group) && group !== '(payload)' && group !== '(builder-canvas)')
}

/** The stylesheet that loads Tailwind 4. */
export const tailwindEntryOf = (app: App): string | null =>
  app.files.find((file) => file.endsWith('.css') && /@import\s+(url\()?['"]tailwindcss['"]/.test(app.read(file))) ?? null

/** True when a collection with this slug is in the source. */
export function hasCollection(app: App, slug: string): boolean {
  const pattern = new RegExp(`\\bslug:\\s*['"]${slug.replace(/[^\w-]/g, '')}['"]`)
  return app.files.some((file) => /\.(ts|js|tsx)$/.test(file) && !file.endsWith('payload-types.ts') && pattern.test(app.read(file)))
}

export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun'

/** From the lockfile, here or in a folder above (a monorepo). Default npm. */
export function packageManagerOf(root: string): PackageManager {
  const locks: [string, PackageManager][] = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ]
  for (let folder = path.resolve(root); ; folder = path.dirname(folder)) {
    for (const [file, manager] of locks) if (fs.existsSync(path.join(folder, file))) return manager
    if (path.dirname(folder) === folder) return 'npm'
  }
}
