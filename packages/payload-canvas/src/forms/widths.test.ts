import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { compile } from 'tailwindcss'

import { FORM_FIELD_WIDTH_CLASSES, formFieldWidthSourceClasses } from './fieldSettings'

const FILE = fileURLToPath(new URL('./widths.css', import.meta.url))

/** The file as it must be. Run the tests with UPDATE_WIDTHS_CSS=1 to write it after a change of the constant. */
function expectedCss(): string {
  return [
    '/* The width classes the form builder writes on form fields (FORM_FIELD_WIDTH_CLASSES), without a',
    '   breakpoint and at each breakpoint of the Styles panel. For a site that renders forms with its',
    '   own Tailwind v4 build: `@import "payload-canvas/forms/widths.css";` after `@import "tailwindcss";`.',
    '   Generated: src/forms/widths.test.ts checks it against the constant. Do not edit by hand. */',
    `@source inline("${formFieldWidthSourceClasses().join(' ')}");`,
    '',
  ].join('\n')
}

describe('forms/widths.css', () => {
  it('lists every width class at every breakpoint, in sync with FORM_FIELD_WIDTH_CLASSES', () => {
    if (process.env.UPDATE_WIDTHS_CSS === '1') fs.writeFileSync(FILE, expectedCss())
    assert.equal(fs.readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n'), expectedCss(), 'Run the tests with UPDATE_WIDTHS_CSS=1 to update src/forms/widths.css.')
    const classes = formFieldWidthSourceClasses()
    assert.equal(classes.length, Object.keys(FORM_FIELD_WIDTH_CLASSES).length * 6)
    for (const name of Object.values(FORM_FIELD_WIDTH_CLASSES)) assert.ok(classes.includes(name), name)
    assert.ok(classes.includes('w-[calc(50%-0.5rem)]'))
    assert.ok(classes.includes('2xl:w-[calc(25%-0.75rem)]'))
  })

  it('makes Tailwind generate the classes with no content to scan', async () => {
    const theme = '@theme { --breakpoint-sm: 40rem; --breakpoint-md: 48rem; --breakpoint-lg: 64rem; --breakpoint-xl: 80rem; --breakpoint-2xl: 96rem; }'
    const compiler = await compile(`${theme}\n@tailwind utilities;\n${fs.readFileSync(FILE, 'utf8')}`)
    const css = compiler.build([])
    assert.match(css, /\.sm\\:w-\\\[calc\\\(50\\%-0\\\.5rem\\\)\\\]/)
    assert.match(css, /\.w-\\\[calc\\\(66\\\.667\\%-0\\\.333rem\\\)\\\]/)
    assert.match(css, /\.\\32 xl\\:w-\\\[calc\\\(25\\%-0\\\.75rem\\\)\\\]/)
    assert.match(css, /width: calc\(50% - 0\.5rem\)/)
  })
})
