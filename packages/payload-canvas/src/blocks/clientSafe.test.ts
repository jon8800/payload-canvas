// The `./blocks` and `./core` entries run in the browser (canvas iframe, admin). They must not
// pull in `node:` modules or Payload's runtime. Type-only imports are erased, so they are allowed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const STATEMENT = /^\s*(?:import|export)\s+(type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

function resolveLocal(from: string, specifier: string): string {
  const base = path.resolve(path.dirname(from), specifier)
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`Cannot resolve ${specifier} from ${from}`)
}

/** The module graph of `entry`: the package files it reaches at runtime, and its imports from outside. */
function moduleGraph(entry: string): { files: string[]; external: string[] } {
  const seen = new Set<string>()
  const external: string[] = []
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const match of readFileSync(file, 'utf8').matchAll(STATEMENT)) {
      const [, typeOnly, specifier = ''] = match
      if (typeOnly) continue
      if (specifier.startsWith('.')) visit(resolveLocal(file, specifier))
      else external.push(`${path.relative(src, file)}: ${specifier}`)
    }
  }
  visit(entry)
  return { files: [...seen].map((file) => path.relative(src, file).replaceAll(path.sep, '/')), external }
}

/** Every runtime import of a non-relative module, reached from `entry` through relative imports. */
const runtimeImports = (entry: string): string[] => moduleGraph(entry).external

describe('client-safe entries', () => {
  it('the check finds runtime imports (server code fails it)', () => {
    const found = runtimeImports(path.join(src, 'plugin/hook.ts'))
    assert.ok(found.some((line) => line.endsWith(': node:crypto')))
    assert.ok(found.some((line) => line.endsWith(': payload')))
  })

  for (const entry of ['blocks/index.ts', 'blocks/client/index.ts', 'core/index.ts']) {
    it(`${entry} has no runtime imports outside the package`, () => {
      assert.deepEqual(runtimeImports(path.join(src, entry)), [])
    })
  }
})

describe('blocks/client: the entry for the client components of a site', () => {
  it('reaches no block definition, so a client file that imports it stays small', () => {
    const { files } = moduleGraph(path.join(src, 'blocks/client/index.ts'))
    assert.deepEqual(files.toSorted(), ['blocks/client/filterLink.ts', 'blocks/client/index.ts', 'core/blockNames.ts', 'core/slotItems.ts', 'css/marker.ts', 'react/render/listChildren.ts', 'react/render/style.ts'])
    // The check works: the full entry reaches the block definitions.
    const full = moduleGraph(path.join(src, 'blocks/index.ts')).files
    assert.ok(full.includes('blocks/defaults.ts') && full.includes('blocks/builtins/filterLink.ts'))
  })

  it('has the same `filterHref` as `payload-canvas/blocks`', async () => {
    const [client, blocks] = await Promise.all([import('./client'), import('./index')])
    assert.equal(client.filterHref, blocks.filterHref)
    assert.deepEqual(client.filterHref('/blog', { page: '2' }, { param: 'category', value: 'news' }), { href: '/blog?category=news', active: false })
  })
})

// What a visitor's browser loads. A barrel import here ships code nobody runs, so these stay small.
describe('what public pages load', () => {
  const light: [entry: string, never: RegExp][] = [
    ['react/motion/runtime.ts', /^(?:core\/(?:index|motion|tree|bindings|fields)\.ts|css\/|blocks\/)/],
    // (The bundler drops the unused half of forms/blocks.ts, so the converter behind it may be in the graph.)
    ['forms/react/index.ts', /^(?:forms\/(?:index|noScript|submission|emails)\.ts|forms\/integrations\/(?!types)|core\/index\.ts)/],
    ['react/components/builtins/Popup.tsx', /^(?:core\/|blocks\/builtins\/)/],
  ]
  for (const [entry, never] of light) {
    it(entry, () => {
      const { files } = moduleGraph(path.join(src, entry))
      assert.deepEqual(files.filter((file) => never.test(file)), [])
    })
  }
})
