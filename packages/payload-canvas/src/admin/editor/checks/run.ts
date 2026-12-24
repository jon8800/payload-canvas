// Runs the page checks and gives each problem its fix.
//
// Rules for a check: it finds something a visitor notices, says it in plain words, and stays quiet
// when it cannot know. Rules for a fix: it keeps the look where it can, it was tried on a copy of
// the page or follows from the content, and it is one undo step.

import { findBlock, getBlockDefinition, walkBlocks } from '../../../core'
import type { Block, Layout, Operation, StyleTokens } from '../../../core/types'
import { storesClasses } from '../actions'
import { inlineUpdate } from '../inline'
import { imageSpotContext, loadMedia, saveMediaAlt } from '../media/actions'
import { mediaRef } from '../media/model'
import { blockName, blockSummary } from '../names'
import { clipName } from '../notify'
import type { Runtime } from '../runtime'
import { overflowClasses, setWhereItApplies } from './classes'
import { altFromName, closest, emptyInEveryLocale, headingFixes, linkSpots, linkTarget, pageFor, summaryOf, type LinkSpot, type PageOption } from './content'
import { brokenPictures, contrastProblems, headingsOf, overflowProblems, picturesOf, smallTargets, smallTexts, textOf, unnamedControls, type OverflowFix, type PagePicture } from './measure'
import { colorReader, copyPage, type PageCopy } from './page'
import type { CheckFix, PageCheck } from './types'

/** Where the document keeps its search title, description and sharing picture (the SEO plugin's `meta` group). */
export type SeoFields = { group: string | null; title: string | null; description: string | null; image: string | null }

export type CheckInput = {
  runtime: Runtime
  tokens: StyleTokens
  seo: SeoFields
  /** The field that holds a document's title, by collection. */
  titleOf: (collection: string) => string | null
}

const PHONE = 375
const LAPTOP = 1280
/** Links asked for at the same time, and at most this many per run. */
const LINK_PARALLEL = 6
const LINK_LIMIT = 60

type Doc = Record<string, unknown>
const record = (value: unknown): Doc | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Doc) : null)
const plural = (count: number, one: string, many: string) => (count === 1 ? one : `${count} ${many}`)

const valueAt = (block: Block, path: string): unknown => path.split('.').reduce<unknown>((value, key) => (Array.isArray(value) ? value[Number(key)] : record(value)?.[key]), block.props ?? {})

/** An `ops` fix that changes the classes of some blocks. A block that is gone is skipped. */
function classFix(label: string, changes: readonly { blockId: string; change: (className: string) => string }[]): CheckFix {
  return {
    kind: 'ops',
    label,
    ops: (layout) => {
      const ops = changes.flatMap(({ blockId, change }): Operation[] => {
        const before = findBlock(layout, blockId)?.className ?? ''
        const after = findBlock(layout, blockId) ? change(before) : before
        return after === before ? [] : [{ type: 'update', id: blockId, className: after || null }]
      })
      return ops.length > 0 ? ops : null
    },
  }
}

type OpsFix = Extract<CheckFix, { kind: 'ops' }>

const propFix = (label: string, id: string, path: string, value: unknown): OpsFix => ({
  kind: 'ops',
  label,
  ops: (layout) => {
    const block = findBlock(layout, id)
    const op = block ? inlineUpdate(block, path, value) : null
    return op ? [op] : null
  },
})

/** The JSON of a REST answer, or null. */
async function get(url: string): Promise<Doc | null> {
  try {
    const response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } })
    return response.ok ? record(await response.json()) : null
  } catch {
    return null
  }
}

export async function runChecks(input: CheckInput): Promise<PageCheck[]> {
  const { runtime } = input
  const source = runtime.iframeRef.current?.contentDocument
  if (!source?.querySelector('[data-builder-root]')) return []
  const laptop = await copyPage(source, LAPTOP)
  const phone = await copyPage(source, PHONE)
  try {
    const page = checkPage(input, laptop, phone)
    const rest = await Promise.all([checkPictures(input, laptop, phone), checkLinks(input, laptop), checkSearch(input, laptop)])
    return [...page, ...rest.flat()]
  } finally {
    laptop.close()
    phone.close()
  }
}

/** A page of the site (it has its own address), not a header, a saved section or a template. */
const isPage = (runtime: Runtime) => {
  const meta = runtime.doc.meta.get()
  return Boolean(meta.url) && !meta.section && !meta.template
}

// ---------------------------------------------------------------------------
// What the rendered page shows
// ---------------------------------------------------------------------------

function checkPage({ runtime, tokens }: CheckInput, laptop: PageCopy, phone: PageCopy): PageCheck[] {
  const { layout, view } = runtime.store.getState()
  const definitions = runtime.config.blocks
  const out: PageCheck[] = []
  const name = (id: string) => {
    const block = findBlock(view, id)
    return block ? clipName(blockSummary(block, runtime.blockLabel(block.type))) : 'A block'
  }
  /** Blocks of a live saved section show on the canvas but belong to another document. */
  const own = (id: string) => findBlock(layout, id) !== null
  const styled = (id: string) => {
    const block = findBlock(layout, id)
    return Boolean(block && storesClasses(runtime, block.type) && getBlockDefinition(definitions, block.type)?.styles !== false)
  }

  // Contrast: texts with the same two colours are one problem.
  const groups = new Map<string, ReturnType<typeof contrastProblems>>()
  for (const problem of contrastProblems(laptop, colorReader(), tokens.colors)) if (own(problem.blockId)) groups.set(problem.key, [...(groups.get(problem.key) ?? []), problem])
  for (const [key, list] of groups) {
    const fixable = list.filter((p) => p.fix && styled(p.blockId))
    const first = list[0]!
    const blocks = [...new Set(fixable.map((p) => p.blockId))]
    const color = fixable[0]?.fix
    out.push({
      id: `contrast:${key}`,
      group: 'read',
      level: 'problem',
      title: list.length === 1 ? 'This text is hard to read' : `${list.length} texts are hard to read`,
      detail: `“${summaryOf(first.text, 50)}” has too little contrast with its background (${first.ratio.toFixed(1)} to 1, it needs ${first.needed}).`,
      blockId: first.blockId,
      fix: color
        ? classFix(
            color.token ? `Use the colour ${color.name}` : 'Use a stronger shade',
            blocks.map((blockId) => ({ blockId, change: (className) => setWhereItApplies(className, 'text-color', color.token ? color.name : `[${color.name}]`, 'xl', tokens) })),
          )
        : null,
    })
  }

  // Headings
  const headings = headingsOf(laptop)
  const levels = headingFixes(
    headings.map((h) => ({ ...h, blockId: h.blockId && own(h.blockId) && findBlock(layout, h.blockId)?.type === 'heading' ? h.blockId : null })),
    isPage(runtime),
  )
  if (levels.size > 0) {
    const [first] = levels.keys()
    const noTitle = isPage(runtime) && !headings.some((h) => h.level === 1)
    out.push({
      id: 'headings',
      group: 'read',
      level: noTitle ? 'problem' : 'tip',
      title: noTitle ? 'The page has no main heading' : headings.filter((h) => h.level === 1).length > 1 ? 'The page has more than one main heading' : 'Heading levels are out of order',
      detail: 'Screen readers and search engines read the page by its headings. The fix changes only the levels. The look stays.',
      blockId: first!,
      fix: {
        kind: 'ops',
        label: `Set ${plural(levels.size, 'the level', 'levels')}`,
        ops: (now) => {
          const ops = [...levels].flatMap(([id, level]): Operation[] => (findBlock(now, id) && findBlock(now, id)?.props?.level !== String(level) ? [{ type: 'update', id, props: { level: String(level) } }] : []))
          return ops.length > 0 ? ops : null
        },
      },
    })
  }

  // Links and buttons without a name
  for (const { blockId, around } of unnamedControls(laptop)) {
    if (!own(blockId)) continue
    out.push({
      id: `name:${blockId}`,
      group: 'read',
      level: 'problem',
      title: 'A link or button has no name',
      detail: `${name(blockId)} shows no text, so a screen reader cannot say what it does.`,
      blockId,
      fix: {
        kind: 'text',
        label: 'Name it',
        field: 'Name for screen readers',
        suggest: 'linkName',
        context: around,
        value: '',
        save: (text) => runtime.store.apply({ type: 'update', id: blockId, attrs: { ariaLabel: text } }),
      },
    })
  }

  // Empty text blocks
  const empty: string[] = []
  walkBlocks(layout, (block) => {
    if ((block.type === 'heading' || block.type === 'text') && !block.bindings?.text && !block.hidden && emptyInEveryLocale(block, 'text')) empty.push(block.id)
  })
  if (empty.length > 0) {
    out.push({
      id: `empty:${empty.join(',')}`,
      group: 'read',
      level: 'tip',
      title: plural(empty.length, 'A text block is empty', 'text blocks are empty'),
      detail: 'Visitors see a gap, and screen readers may stop at it.',
      blockId: empty[0]!,
      fix: {
        kind: 'ops',
        label: empty.length === 1 ? 'Remove it' : 'Remove them',
        ops: (now) => {
          const ops = empty.flatMap((id): Operation[] => (findBlock(now, id) ? [{ type: 'remove', id }] : []))
          return ops.length > 0 ? ops : null
        },
      },
    })
  }

  // Leftover sample text
  walkBlocks(view, (block) => {
    const text = typeof block.props?.text === 'string' ? block.props.text : ''
    if (/\blorem ipsum\b/i.test(text)) {
      out.push({ id: `lorem:${block.id}`, group: 'read', level: 'problem', title: 'Sample text is still on the page', detail: `“${summaryOf(text, 60)}”`, blockId: block.id, fix: null })
    }
  })

  // Phones
  for (const problem of overflowProblems(phone)) {
    if (!own(problem.blockId)) continue
    const { fix } = problem
    out.push({
      id: `wide:${problem.blockId}`,
      group: 'phone',
      level: 'problem',
      title: 'The page is wider than a phone',
      detail: `${name(problem.blockId)} sticks out by ${problem.by} px, so the whole page slides sideways.`,
      blockId: problem.blockId,
      fix: fix && styled(problem.blockId) ? classFix(OVERFLOW_LABELS[fix], [{ blockId: problem.blockId, change: (className) => overflowClasses(className, fix, tokens) }]) : null,
    })
  }
  const small = [...smallTexts(phone)].filter(([id]) => own(id) && styled(id))
  if (small.length > 0) {
    out.push({
      id: `small:${small.map(([id]) => id).join(',')}`,
      group: 'phone',
      level: 'tip',
      title: small.length === 1 ? 'A text is very small on phones' : `${small.length} texts are very small on phones`,
      detail: `The smallest is ${Math.min(...small.map(([, size]) => size)).toFixed(0)} px. Under 12 px most people have to zoom in.`,
      blockId: small[0]![0],
      fix: classFix('Make it 12 px', small.map(([blockId]) => ({ blockId, change: (className) => setWhereItApplies(className, 'font-size', tokens.fontSizes.find((t) => t.name === 'xs')?.value === '0.75rem' ? 'xs' : '[12px]', 'base', tokens) }))),
    })
  }
  const targets = [...smallTargets(phone)].filter(([id]) => own(id) && styled(id))
  if (targets.length > 0) {
    out.push({
      id: `target:${targets.map(([id]) => id).join(',')}`,
      group: 'phone',
      level: 'tip',
      title: targets.length === 1 ? 'A link is hard to tap' : `${targets.length} links are hard to tap`,
      detail: `${name(targets[0]![0])} is ${targets[0]![1].width} by ${targets[0]![1].height} px. A finger needs at least 24 by 24.`,
      blockId: targets[0]![0],
      fix: classFix(
        'Make it larger',
        targets.map(([blockId]) => ({
          blockId,
          change: (className) => setWhereItApplies(setWhereItApplies(className, 'min-height', '6', 'base', tokens), 'min-width', '6', 'base', tokens),
        })),
      ),
    })
  }

  // Popups in the visitor's face
  walkBlocks(layout, (block) => {
    const seconds = block.props?.openSeconds
    if (block.type !== 'popup' || block.props?.openWhen !== 'delay' || typeof seconds !== 'number' || seconds >= 5) return
    out.push({
      id: `popup:${block.id}`,
      group: 'phone',
      level: 'tip',
      title: 'A popup opens almost at once',
      detail: 'Search engines may rank a page lower on phones when a popup covers it right away.',
      blockId: block.id,
      fix: propFix('Wait 10 seconds', block.id, 'openSeconds', 10),
    })
  })
  return out
}

const OVERFLOW_LABELS: Record<OverflowFix, string> = {
  width: 'Keep it inside the screen',
  columns: 'One column on phones',
  wrap: 'Wrap onto more lines',
  words: 'Break long words',
  scroll: 'Let it scroll by itself',
}

// ---------------------------------------------------------------------------
// Pictures: alt text, and the first picture's loading
// ---------------------------------------------------------------------------

async function checkPictures({ runtime }: CheckInput, laptop: PageCopy, phone: PageCopy): Promise<PageCheck[]> {
  const { layout } = runtime.store.getState()
  const pictures = picturesOf(laptop).filter((p) => findBlock(layout, p.blockId))
  const out: PageCheck[] = []

  // One picture used twice needs its alt text once: it is stored with the picture.
  const asked = new Set<string>()
  const broken = brokenPictures(runtime.iframeRef.current!.contentDocument!)
  for (const [id, alt] of broken) {
    if (!findBlock(layout, id)) continue
    out.push({ id: `broken:${id}`, group: 'read', level: 'problem', title: alt ? `“${summaryOf(alt, 40)}” does not load` : 'A picture does not load', detail: 'Its file is missing. Visitors see an empty box. Choose another picture.', blockId: id, fix: null })
  }
  const missing = pictures.filter((p) => !broken.has(p.blockId) && !p.alt && !p.inNamedLink && p.path !== null && findBlock(layout, p.blockId)?.props?.decorative !== true)
  const checks = await Promise.all(
    missing.map(async (picture): Promise<PageCheck | null> => {
      const { blockId, path } = picture
      const context = imageSpotContext(runtime, { id: blockId }, path!)
      const ref = context ? mediaRef(context.spot, valueAt(context.block, path!)) : null
      if (!context || !ref) return null
      const key = `${ref.collection}:${ref.id}`
      if (asked.has(key)) return null
      asked.add(key)
      const media = await loadMedia(runtime, ref.collection, ref.id)
      if (!media) return null
      const image = runtime.iframeRef.current?.contentDocument?.querySelector<HTMLImageElement>(`[data-block-id="${CSS.escape(blockId)}"] img, img[data-block-id="${CSS.escape(blockId)}"]`)
      const isImageBlock = 'decorative' in Object.fromEntries((getBlockDefinition(runtime.config.blocks, context.block.type)?.fields ?? []).flatMap((f) => ('name' in f ? [[f.name, f]] : [])))
      const filename = typeof media.filename === 'string' ? media.filename : ''
      return {
        id: `alt:${key}`,
        group: 'read',
        level: 'problem',
        title: 'A picture has no description',
        detail: `People who cannot see ${filename ? `“${filename}”` : 'it'} do not know it is there. Search engines read the description too.`,
        blockId,
        fix: {
          kind: 'text',
          label: 'Describe it',
          field: 'What the picture shows',
          suggest: 'alt',
          context: picture.around,
          value: altFromName(filename),
          ...(image ? { image } : {}),
          save: async (text) => {
            await saveMediaAlt(runtime, ref.collection, ref.id, text)
            return true
          },
          ...(isImageBlock ? { decorative: () => runtime.store.apply({ type: 'update', id: blockId, props: { decorative: true } }) } : {}),
        },
      }
    }),
  )
  out.push(...checks.filter((c): c is PageCheck => c !== null))

  // The first screen's largest picture decides how fast the page feels: it loads first.
  const lead = leadPicture(laptop) ?? leadPicture(phone)
  const leadBlock = lead ? findBlock(layout, lead.blockId) : null
  if (lead && !lead.eager && leadBlock?.type === 'image' && leadBlock.props?.priority !== true) {
    out.push({
      id: `first:${lead.blockId}`,
      group: 'speed',
      level: 'tip',
      title: 'The main picture loads late',
      detail: 'It is the first thing visitors see. Loading it first makes the page feel much faster.',
      blockId: lead.blockId,
      fix: {
        kind: 'ops',
        label: 'Load it first',
        ops: (now) => (findBlock(now, lead.blockId) ? [{ type: 'update', id: lead.blockId, props: { priority: true, ...(leadBlock.props?.sizes ? {} : { sizes: sizesFor(laptop, phone, lead) }) } }] : null),
      },
    })
  }
  const late = pictures.filter((p) => findBlock(layout, p.blockId)?.props?.priority === true && p.top > laptop.win.innerHeight * 1.5)
  if (late.length > 0) {
    out.push({
      id: `eager:${late.map((p) => p.blockId).join(',')}`,
      group: 'speed',
      level: 'tip',
      title: plural(late.length, 'A picture further down loads first', 'pictures further down load first'),
      detail: 'They take the connection away from what visitors see first.',
      blockId: late[0]!.blockId,
      fix: {
        kind: 'ops',
        label: 'Load them when needed',
        ops: (now) => {
          const ops = late.flatMap((p): Operation[] => (findBlock(now, p.blockId)?.props?.priority ? [{ type: 'update', id: p.blockId, props: { priority: false } }] : []))
          return ops.length > 0 ? ops : null
        },
      },
    })
  }
  return out
}

/** The largest picture of the first screen, when it is large enough to matter. */
function leadPicture(page: PageCopy): PagePicture | null {
  const height = page.win.innerHeight
  return (
    picturesOf(page)
      .filter((p) => p.top < height * 0.9 && p.width * p.height > page.width * height * 0.08)
      .toSorted((a, b) => b.width * b.height - a.width * a.height)[0] ?? null
  )
}

/** The HTML `sizes` value for a picture, from its width on both screens. */
function sizesFor(laptop: PageCopy, phone: PageCopy, picture: PagePicture): string {
  const share = (page: PageCopy) => {
    const found = picturesOf(page).find((p) => p.blockId === picture.blockId)
    return found ? Math.min(100, Math.ceil((found.width / page.width) * 20) * 5) : 100
  }
  const [large, small] = [share(laptop), share(phone)]
  return large === small ? `${large}vw` : `(min-width: 768px) ${large}vw, ${small}vw`
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

/** The pages a link of this block can point at. */
async function loadPages({ runtime, titleOf }: CheckInput, collections: readonly string[]): Promise<PageOption[]> {
  const lists = await Promise.all(
    collections.map(async (collection) => {
      const title = titleOf(collection)
      const params = new URLSearchParams({ limit: '300', depth: '0', 'select[slug]': 'true', ...(title ? { [`select[${title}]`]: 'true' } : {}) })
      const result = await get(`${runtime.api}/${encodeURIComponent(collection)}?${params}`)
      const docs = Array.isArray(result?.docs) ? result.docs : []
      return docs.flatMap((doc: unknown): PageOption[] => {
        const row = record(doc)
        if (!row || (typeof row.id !== 'string' && typeof row.id !== 'number')) return []
        const own = title && typeof row[title] === 'string' ? (row[title] as string) : ''
        const slug = typeof row.slug === 'string' ? row.slug : ''
        return own || slug ? [{ collection, id: row.id, title: own || slug, slug }] : []
      })
    }),
  )
  return lists.flat()
}

/** Points a link at a page of the site, so it follows the page when its address changes. */
const toPage = (block: Block, spot: LinkSpot, page: PageOption): OpsFix =>
  propFix(`Link to ${page.title}`, block.id, spot.path, {
    ...spot.value,
    type: 'reference',
    reference: spot.collections.length > 1 ? { relationTo: page.collection, value: page.id } : page.id,
  })

/** Several fixes of the same kind as one. */
const allOf = (fixes: OpsFix[]): OpsFix => ({ kind: 'ops', label: fixes[0]!.label, ops: (layout) => fixes.flatMap((fix) => fix.ops(layout) ?? []) })

async function checkLinks(input: CheckInput, laptop: PageCopy): Promise<PageCheck[]> {
  const { runtime } = input
  const { layout, view } = runtime.store.getState()
  const out: PageCheck[] = []
  const spots: { block: Block; spot: LinkSpot }[] = []
  const popups = new Set<string>()
  walkBlocks(view, (block) => {
    if (block.hidden) return
    if (typeof block.props?.anchor === 'string') popups.add(block.props.anchor.replace(/^#/, ''))
    for (const spot of linkSpots(block, getBlockDefinition(runtime.config.blocks, block.type))) spots.push({ block, spot })
  })
  const collections = [...new Set(spots.flatMap(({ spot }) => spot.collections))]
  const pages = spots.length > 0 && collections.length > 0 ? await loadPages(input, collections) : []
  /** The words of a link: its row's label, or the block's text on the page. */
  const labelOf = (block: Block, path: string): string => {
    const row = path.includes('.') ? record(valueAt(block, path.split('.').slice(0, -1).join('.'))) : null
    const own = row?.label ?? row?.text ?? block.props?.label ?? block.props?.text
    if (typeof own === 'string' && own.trim()) return own.trim()
    return (laptop.doc.querySelector(`[data-block-id="${CSS.escape(block.id)}"]`)?.textContent ?? '').replace(/\s+/g, ' ').trim()
  }
  const ids = new Set([...laptop.doc.querySelectorAll('[id]')].map((el) => el.id))
  const addresses = new Map<string, { block: Block; spot: LinkSpot | null; text: string }[]>()
  for (const { block, spot } of spots) {
    const target = linkTarget(spot.value)
    const text = labelOf(block, spot.path)
    if (target.kind === 'empty') {
      // A menu heading, a list item or a box without a link is fine. A button that does nothing is not.
      if (block.type !== 'button' || !text || block.bindings?.link) continue
      const page = pageFor(text, pages)
      out.push({
        id: `nolink:${block.id}:${spot.path}`,
        group: 'links',
        level: 'problem',
        title: `“${summaryOf(text, 40)}” goes nowhere`,
        detail: 'The button has no link yet.',
        blockId: block.id,
        fix: page ? toPage(block, spot, page) : null,
      })
      continue
    }
    if (target.kind !== 'url') continue
    if (target.url.startsWith('#') && target.url.length > 1) {
      const anchor = decodeURIComponent(target.url.slice(1))
      if (ids.has(anchor) || popups.has(anchor) || anchor === 'top') continue
      out.push(anchorCheck(runtime, view, block, spot, anchor, text, [...ids, ...popups]))
      continue
    }
    if (/^http:\/\/(?!localhost|127\.)/i.test(target.url)) {
      out.push({
        id: `http:${block.id}:${spot.path}`,
        group: 'links',
        level: 'tip',
        title: 'A link is not secure',
        detail: `${target.url} opens without encryption.`,
        blockId: block.id,
        fix: propFix('Use https', block.id, spot.path, { ...spot.value, url: target.url.replace(/^http:/i, 'https:') }),
      })
    }
  }

  // Addresses on this site: does the page exist? (Other sites cannot be asked from the browser.)
  const origin = window.location.origin
  for (const el of laptop.doc.querySelectorAll('[data-builder-root] a[href]')) {
    const href = el.getAttribute('href') ?? ''
    const id = el.closest('[data-block-id]')?.getAttribute('data-block-id')
    const block = id ? findBlock(view, id) : null
    if (!block || !/^(\/(?!\/)|https?:)/.test(href)) continue
    const url = new URL(href, origin)
    if (url.origin !== origin || url.pathname.startsWith(`${runtime.api}/`)) continue
    const spot = linkSpots(block, getBlockDefinition(runtime.config.blocks, block.type)).find((s) => {
      const target = linkTarget(s.value)
      return target.kind === 'url' && target.url === href
    })
    addresses.set(url.pathname, [...(addresses.get(url.pathname) ?? []), { block, spot: spot ?? null, text: (el.textContent ?? '').trim() }])
  }
  const queue = [...addresses].slice(0, LINK_LIMIT)
  const ask = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const [path, uses] = entry
      // Without the admin's cookies: a draft only editors see is missing for visitors.
      const status = await fetch(path, { method: 'HEAD', credentials: 'omit' }).then((r) => r.status, () => 0)
      if (status !== 404 && status !== 410) continue
      const { block, spot, text } = uses[0]!
      const page = spot ? (closest(path.split('/').at(-1) ?? '', pages.filter((p) => p.slug), (p) => p.slug.split('/').at(-1) ?? '') ?? pageFor(text, pages)) : null
      out.push({
        id: `dead:${path}`,
        group: 'links',
        level: 'problem',
        title: spot ? `${path} does not exist` : `${path} is not published`,
        detail: `${text ? `“${summaryOf(text, 40)}”` : 'A link'} leads to an error page${uses.length > 1 ? `, in ${uses.length} places` : ''}.`,
        blockId: block.id,
        fix: page ? allOf(uses.flatMap((use) => (use.spot ? [toPage(use.block, use.spot, page)] : []))) : null,
      })
    }
  }
  await Promise.all(Array.from({ length: LINK_PARALLEL }, ask))
  // Page order, not the order the answers came in.
  const order = new Map<string, number>()
  walkBlocks(layout, (block) => void order.set(block.id, order.size))
  return out.toSorted((a, b) => (order.get(a.blockId ?? '') ?? 0) - (order.get(b.blockId ?? '') ?? 0))
}

function anchorCheck(runtime: Runtime, view: Layout, block: Block, spot: LinkSpot, anchor: string, text: string, known: readonly string[]): PageCheck {
  // A section with that name but no id gets the id. Else the link goes to an id that is close.
  const sections = view.blocks.filter((b) => !b.attrs?.id)
  const wanted = `${anchor.replace(/[-_]+/g, ' ')}`
  const option = (b: Block): PageOption => ({ collection: '', id: b.id, title: blockName(b, runtime.blockLabel(b.type)), slug: headingText(b) })
  const section = pageFor(wanted, sections.map(option)) ?? pageFor(text, sections.map(option))
  const near = closest(anchor, known, (id) => id)
  const fix: CheckFix | null = section
    ? { kind: 'ops', label: `Point it at ${section.title}`, ops: (now) => (findBlock(now, String(section.id)) ? [{ type: 'update', id: String(section.id), attrs: { id: anchor } }] : null) }
    : near
      ? propFix(`Link to #${near}`, block.id, spot.path, { ...spot.value, url: `#${near}` })
      : null
  return {
    id: `anchor:${block.id}:${spot.path}`,
    group: 'links',
    level: 'problem',
    title: `#${anchor} is not on this page`,
    detail: `A click on “${summaryOf(text || 'the link', 40)}” does nothing.`,
    blockId: block.id,
    fix: fix && /^[A-Za-z][\w-]*$/.test(anchor) ? fix : near ? fix : null,
  }
}

/** The first heading inside a block. */
function headingText(block: Block): string {
  let found = ''
  walkBlocks({ version: 1, blocks: [block] }, (b) => {
    if (!found && b.type === 'heading' && typeof b.props?.text === 'string') found = b.props.text
  })
  return found
}

// ---------------------------------------------------------------------------
// Search results and sharing
// ---------------------------------------------------------------------------

async function checkSearch({ runtime, seo }: CheckInput, laptop: PageCopy): Promise<PageCheck[]> {
  if (!isPage(runtime) || !seo.group) return []
  const meta = runtime.doc.meta.get()
  const locale = runtime.store.getState().locale
  const doc = await get(`${runtime.api}/${encodeURIComponent(meta.collection)}/${encodeURIComponent(meta.id)}?depth=0&draft=true${locale ? `&locale=${encodeURIComponent(locale)}` : ''}`)
  if (!doc) return []
  const group = record(doc[seo.group]) ?? {}
  const text = textOf(laptop)
  const context = `Page: ${meta.title}\n\n${text}`.slice(0, 4000)
  const { group: groupName } = seo
  const save = (field: string) => async (value: unknown) => {
    // The newest values of the group, so a change made meanwhile stays.
    const now = await get(`${runtime.api}/${encodeURIComponent(meta.collection)}/${encodeURIComponent(meta.id)}?depth=0&draft=true${locale ? `&locale=${encodeURIComponent(locale)}` : ''}`)
    return runtime.doc.saveField(groupName, { ...record(now?.[groupName]), [field]: value }, locale)
  }
  const out: PageCheck[] = []
  const add = (field: 'title' | 'description', problem: { title: string; detail: string; level: PageCheck['level'] } | null, start: string) => {
    const name = seo[field]
    if (!name || !problem) return
    out.push({
      id: `seo:${field}`,
      group: 'search',
      ...problem,
      blockId: null,
      open: 'settings',
      fix: {
        kind: 'text',
        label: field === 'title' ? 'Write a title' : 'Write a description',
        field: field === 'title' ? 'Title in search results' : 'Description in search results',
        suggest: field === 'title' ? 'metaTitle' : 'metaDescription',
        context,
        value: start,
        ready: start !== '',
        multiline: field === 'description',
        save: save(name),
      },
    })
  }
  const title = String(group[seo.title ?? ''] ?? '').trim()
  add(
    'title',
    !title
      ? { title: 'No title for search results', detail: 'Google shows this as the blue link.', level: 'tip' }
      : title.length > 65
        ? { title: 'The search title is too long', detail: `It has ${title.length} characters. Google cuts it after about 60.`, level: 'tip' }
        : null,
    title ? '' : meta.title,
  )
  const description = String(group[seo.description ?? ''] ?? '').trim()
  const paragraphs = text.split('\n').filter((line) => line.length > 60)
  add(
    'description',
    !description
      ? { title: 'No description for search results', detail: 'Google shows it under the title, and it decides who clicks.', level: 'problem' }
      : description.length > 170
        ? { title: 'The search description is too long', detail: `It has ${description.length} characters. Google cuts it after about 155.`, level: 'tip' }
        : null,
    summaryOf(description || (paragraphs[0] ?? '')),
  )
  if (seo.image && !group[seo.image]) {
    const field = seo.image
    const picture = picturesOf(laptop).find((p) => p.width > 300 && p.path && findBlock(runtime.store.getState().layout, p.blockId))
    const spot = picture ? imageSpotContext(runtime, { id: picture.blockId }, picture.path!) : null
    const ref = spot && picture ? mediaRef(spot.spot, valueAt(spot.block, picture.path!)) : null
    out.push({
      id: 'seo:image',
      group: 'search',
      level: 'tip',
      title: 'No picture for sharing',
      detail: 'A link to this page shows without a picture in messages and on social media.',
      blockId: null,
      open: 'settings',
      fix: ref ? { kind: 'save', label: 'Use the first picture', save: () => save(field)(ref.id) } : null,
    })
  }
  return out
}
