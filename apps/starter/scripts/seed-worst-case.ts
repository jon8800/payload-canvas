// Worst-case pages for stress-testing the page builder UI (the break-ui check): realistic data
// that demo content never has. Long and unbreakable names, one-letter names, emoji, right-to-left
// text, markup in a name, deep nesting, and the empty, one-block and 1,000-block pages. Each run
// replaces the pages it made before (found by slug). Run with `pnpm seed:worst-case`, then open:
//   Worst case   /admin/builder/pages/<id of "worst-case">
//   Empty        "worst-case-empty"   One block "worst-case-one"   1,000 blocks "worst-case-1000"
import { getPayload, type Payload } from 'payload'
import config from '@payload-config'
import { createId, type Block, type Layout } from 'payload-canvas/core'

const block = (type: string, props: Record<string, unknown> = {}, extra: Partial<Block> = {}): Block => ({ id: createId(), type, props, ...extra })
const stack = (children: Block[], extra: Partial<Block> = {}): Block => block('stack', {}, { className: 'flex flex-col gap-4 p-6', slots: { children }, ...extra })

/** Twelve stacks inside each other: deep Layers indents and a long breadcrumb. */
function nested(depth: number): Block {
  let inner: Block = block('text', { text: 'The innermost block, twelve levels down.' })
  for (let i = depth; i > 0; i--) inner = stack([inner], { label: i % 3 === 0 ? `Level ${i}: Paramètres de confidentialité et de sécurité` : undefined })
  return inner
}

function worstCase(): Layout {
  return {
    version: 1,
    blocks: [
      stack(
        [
          block('heading', { text: 'Benachrichtigungseinstellungen', level: '1' }, { className: 'text-5xl font-bold' }),
          block('text', { text: 'Write to bartholomew.fitzgerald@northwind-industries-holdings.example.com or open https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved' }),
          block('button', { label: 'Paramètres de confidentialité et de sécurité', link: { type: 'url', url: '/contact' } }, { className: 'rounded-md bg-black px-4 py-2 text-white' }),
        ],
        // The editor caps a typed name at 80 characters; the API and MCP do not.
        { label: 'Aleksandra Wiśniewska-Kowalczyk’s testimonials for the Q3 Board Deck — FINAL (revised) v12 [approved by legal]' },
      ),
      stack([block('text', { text: 'A block named with one letter.' })], { label: 'J' }),
      stack([block('text', { text: 'Emoji at the start of a name.' })], { label: '👩🏽‍💻 Priya’s section' }),
      stack([block('text', { text: 'نص عربي من اليمين إلى اليسار' })], { label: 'نور الهدى عبد الرحمن' }),
      stack([block('text', { text: 'Markup in a name must show as text.' })], { label: '<script>alert(1)</script> &amp; **bold**' }),
      stack([block('heading', { text: 'Đặng Thị Ngọc Hân', level: '2' }), block('text', { text: '王秀英 · Ólafur Darri Ólafsson · Seán O’Brien-Ó Súilleabháin' })]),
      // A name with a line break, and a block whose text is one long line.
      stack([block('text', { text: 'Line one\nLine two' })], { label: 'Line one\nLine two' }),
      block('text', { text: 'IMG_20250914_183022_HDR_portrait_edited_edited.HEIC_Q3-Board-Deck-FINAL-revised-v12-approved-by-legal-2026-12-04.pdf' }),
      // Content with nothing to name the block by: empty text and an empty image.
      stack([block('text', { text: '' }), block('image', {})]),
      // A stack with exactly one child and a grid with twelve.
      stack([block('heading', { text: 'One child', level: '3' })]),
      block('grid', {}, { className: 'grid grid-cols-3 gap-4', slots: { children: Array.from({ length: 12 }, (_, i) => block('text', { text: `Card ${i + 1}` })) } }),
      nested(12),
    ],
  }
}

/** About 1,000 blocks: 200 cards of a heading, a text, a button and their stack. */
function huge(): Layout {
  const cards = Array.from({ length: 200 }, (_, i) =>
    stack([block('heading', { text: `Card ${i + 1}`, level: '3' }), block('text', { text: 'A short line of copy for this card.' }), block('button', { label: 'Read more', link: { type: 'url', url: '/contact' } })]),
  )
  return { version: 1, blocks: [block('grid', {}, { className: 'grid grid-cols-4 gap-4', slots: { children: cards } })] }
}

const PAGES: { slug: string; title: string; layout: () => Layout }[] = [
  { slug: 'worst-case', title: 'Paramètres de confidentialité et de sécurité — Aleksandra Wiśniewska-Kowalczyk’s Q3 Board Deck (revised) v12', layout: worstCase },
  { slug: 'worst-case-empty', title: 'Worst case: empty', layout: () => ({ version: 1, blocks: [] }) },
  { slug: 'worst-case-one', title: 'J', layout: () => ({ version: 1, blocks: [block('heading', { text: 'One block', level: '1' })] }) },
  { slug: 'worst-case-1000', title: 'Worst case: 1,000 blocks', layout: huge },
]

async function upsert(payload: Payload, page: (typeof PAGES)[number]): Promise<number | string> {
  const found = await payload.find({ collection: 'pages', where: { slug: { equals: page.slug } }, limit: 1, depth: 0, draft: true })
  const data = { title: page.title, slug: page.slug, builder: page.layout(), _status: 'draft' as const }
  if (found.docs[0]) {
    const doc = await payload.update({ collection: 'pages', id: found.docs[0].id, data: data as never, draft: true })
    return doc.id
  }
  const doc = await payload.create({ collection: 'pages', data: data as never, draft: true })
  return doc.id
}

const payload = await getPayload({ config })
for (const page of PAGES) {
  const id = await upsert(payload, page)
  console.log(`${page.slug}: /admin/builder/pages/${id}`)
}
process.exit(0)
