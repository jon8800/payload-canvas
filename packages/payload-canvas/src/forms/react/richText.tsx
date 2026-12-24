// A form's rich text (a message between the fields, the text after sending) without Lexical's
// converters: those weigh more than the rest of a form, and a form's texts use only paragraphs,
// headings, lists, quotes, links and text formats. Server and client components can use it.

import { createElement, Fragment, type CSSProperties, type ReactNode } from 'react'

type Node = { type?: string; tag?: string; text?: string; format?: number | string; children?: Node[]; fields?: Record<string, unknown>; url?: string; listType?: string }

/** Lexical's format bits, with the tag for each. */
const FORMATS: [number, string][] = [
  [1, 'strong'],
  [2, 'em'],
  [4, 's'],
  [8, 'u'],
  [16, 'code'],
  [32, 'sub'],
  [64, 'sup'],
]

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const ALIGN = new Set(['left', 'center', 'right', 'justify', 'start', 'end'])

/** An address a link may have: a web address, a path, an anchor, an email or a phone number. */
const safeHref = (href: unknown): string | undefined => (typeof href === 'string' && /^(?:https?:|mailto:|tel:|\/|#|\?)/i.test(href.trim()) ? href.trim() : undefined)

export type FormRichTextOptions = {
  /** The address of a link to a document (`{ type: 'reference', reference: { relationTo, value } }`), as your `resolveLink`. */
  resolveLink?: (link: { type: 'reference'; reference: { relationTo: string; value: unknown } | null }) => string | null | undefined
}

function textNode(node: Node): ReactNode {
  const bits = typeof node.format === 'number' ? node.format : 0
  return FORMATS.reduce<ReactNode>((inner, [bit, tag]) => (bits & bit ? createElement(tag, null, inner) : inner), node.text ?? '')
}

function linkNode(node: Node, options: FormRichTextOptions): ReactNode {
  const fields = node.fields ?? {}
  const href = safeHref(fields.linkType === 'internal' ? options.resolveLink?.({ type: 'reference', reference: (fields.doc as { relationTo: string; value: unknown } | undefined) ?? null }) : (fields.url ?? node.url))
  const inside = children(node, options)
  if (!href) return inside
  return (
    <a href={href} {...(fields.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {inside}
    </a>
  )
}

const children = (node: Node, options: FormRichTextOptions): ReactNode =>
  // oxlint-disable-next-line react/no-array-index-key -- stored text never changes its order while it shows
  (node.children ?? []).map((child, index) => <Fragment key={index}>{render(child, options)}</Fragment>)

function render(node: Node, options: FormRichTextOptions): ReactNode {
  const align: { style?: CSSProperties } = typeof node.format === 'string' && ALIGN.has(node.format) ? { style: { textAlign: node.format as CSSProperties['textAlign'] } } : {}
  switch (node.type) {
    case 'text':
      return textNode(node)
    case 'linebreak':
      return <br />
    case 'horizontalrule':
      return <hr />
    case 'link':
    case 'autolink':
      return linkNode(node, options)
    case 'heading':
      return createElement(HEADINGS.has(node.tag ?? '') ? node.tag! : 'h3', align, children(node, options))
    case 'quote':
      return <blockquote {...align}>{children(node, options)}</blockquote>
    case 'list':
      return createElement(node.listType === 'number' ? 'ol' : 'ul', null, children(node, options))
    case 'listitem':
      return <li>{children(node, options)}</li>
    case 'paragraph':
      return <p {...align}>{children(node, options)}</p>
    default:
      return children(node, options)
  }
}

/** Lexical JSON as React elements. Null when there is no text. */
export function formRichText(content: unknown, options: FormRichTextOptions = {}): ReactNode {
  const root = (content as { root?: Node } | null | undefined)?.root
  return root?.children?.length ? children(root, options) : null
}
