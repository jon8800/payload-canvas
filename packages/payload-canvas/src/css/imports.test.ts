import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { clearCssCache, compileClasses, cssInputKey, cssSourceText, getStyleTokens, localImportIds, tracingIncludes } from './index'

// A CSS entry that keeps its site utilities in a local file (`@import "./tones.css"`), as many
// sites do. The temp folder sits in the package's node_modules, so `@import "tailwindcss"` resolves.
const here = path.dirname(fileURLToPath(import.meta.url))
let dir = ''
let entry = ''
let tones = ''
let tick = 0

/** Writes a file with a new modification time, so the file cache sees the change. */
async function write(file: string, content: string) {
  await writeFile(file, content)
  const time = new Date(Date.UTC(2026, 0, 1) + ++tick * 1000)
  await utimes(file, time, time)
}

before(async () => {
  const cache = path.join(here, '..', '..', 'node_modules', '.cache')
  await mkdir(cache, { recursive: true })
  dir = await mkdtemp(path.join(cache, 'payload-canvas-imports-'))
  entry = path.join(dir, 'globals.css')
  tones = path.join(dir, 'tones.css')
  await write(entry, '@import "tailwindcss";\n/* @import "./ignored.css"; */\n@import "./tones.css";\n')
  await write(tones, '@import "./deep/more.css";\n@utility tone-card { color: red; }\n')
  await mkdir(path.join(dir, 'deep'))
  await write(path.join(dir, 'deep', 'more.css'), '@utility more-card { color: blue; }\n')
  clearCssCache()
})

after(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('local @import stylesheets', () => {
  test('localImportIds lists files, not packages, and skips comments', () => {
    assert.deepEqual(localImportIds('@import "tailwindcss";\n/* @import "./no.css"; */\n@import "./a.css" layer(base);\n@import url("../b.css");'), ['./a.css', '../b.css'])
  })

  test('a change in an imported file reaches the compile, the tokens and the input key', async () => {
    const options = { entry }
    const first = await compileClasses(['tone-card'], options)
    assert.match(first, /color: red/)
    const key = await cssInputKey(options)
    const source = await cssSourceText(entry)
    assert.match(source, /tone-card/)
    assert.match(source, /more-card/)
    const tokensBefore = await getStyleTokens(options)

    await write(tones, '@import "./deep/more.css";\n@utility tone-card { color: green; }\n')
    const second = await compileClasses(['tone-card'], options)
    assert.match(second, /color: green/)
    assert.notEqual(await cssInputKey(options), key)
    assert.notEqual(await cssSourceText(entry), source)
    assert.notEqual(await getStyleTokens(options), tokensBefore)
  })

  test('tracingIncludes lists the imported files relative to the app', () => {
    const root = path.dirname(dir)
    const name = path.basename(dir)
    const globs = tracingIncludes(`${name}/globals.css`, root)
    assert.equal(globs[0], `./${name}/globals.css`)
    assert.ok(globs.includes(`./${name}/tones.css`))
    assert.ok(globs.includes(`./${name}/deep/more.css`))
    assert.ok(!globs.some((g) => g.includes('ignored')))
  })
})
