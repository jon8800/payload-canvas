// Marks on block components, kept in WeakSets. A WeakSet never reads a property of the component,
// so a client reference (a 'use client' component seen from the server) is safe to test.

import type { ComponentType } from 'react'

import type { BlockComponentProps } from './types'

const pageDataComponents = new WeakSet<object>()
const serverComponents = new WeakSet<object>()
const linkComponents = new WeakSet<object>()

/**
 * Marks a block component that reads the page data (`BlockComponentProps.pageData`, the
 * `pageData` of `RenderLayout` and of the canvas). Other components never get it, so a client
 * component does not carry the page data in the page's payload. `fromPayloadComponent` marks its
 * components itself.
 */
export function withPageData<C extends ComponentType<BlockComponentProps>>(component: C): C {
  pageDataComponents.add(component)
  return component
}

export const readsPageData = (component: unknown): boolean =>
  typeof component === 'function' && pageDataComponents.has(component)

/**
 * Marks a block component that renders links with the site's link component
 * (`BlockComponentProps.linkComponent`, the `linkComponent` of `RenderLayout`, for example
 * `next/link`). Other components never get it. The built-in button, link and menu are marked.
 */
export function withLinkComponent<C extends ComponentType<BlockComponentProps>>(component: C): C {
  linkComponents.add(component)
  return component
}

export const readsLinkComponent = (component: unknown): boolean =>
  typeof component === 'function' && linkComponents.has(component)

const clientLinkComponents = new WeakSet<object>()

/**
 * Marks a client block component that renders links. A function cannot pass from the server to a
 * client component (and Next's server `next/link` is a function), so it gets
 * `BlockComponentProps.clientLinks: true` instead when the site sets `linkComponent`, and renders
 * `next/link` itself. The built-in menu is marked.
 */
export function withClientLinks<C extends ComponentType<BlockComponentProps>>(component: C): C {
  clientLinkComponents.add(component)
  return component
}

export const readsClientLinks = (component: unknown): boolean =>
  typeof component === 'function' && clientLinkComponents.has(component)

const blockShapeComponents = new WeakSet<object>()

/**
 * Marks a client block component that reads from `block` only its id, type, `hidden`, own props,
 * part classes and the outline of its slots (ids, types, `hidden`, the item count of a list), not
 * the text, classes or loaded documents of the blocks inside it. On the site it gets `blockShape`
 * of the block: a client component's props travel in the page's payload, and the server renders
 * those inner blocks into `slots` anyway. The built-in interactive blocks are marked.
 */
export function withBlockShape<C extends ComponentType<BlockComponentProps>>(component: C): C {
  blockShapeComponents.add(component)
  return component
}

export const readsBlockShape = (component: unknown): boolean =>
  typeof component === 'function' && blockShapeComponents.has(component)

const boundPropsComponents = new WeakSet<object>()

/**
 * Internal: marks the canvas's `ServerBlock`. Inside a list or repeat item it gets
 * `BlockComponentProps.boundProps`, the values the item's bindings gave the block, because the
 * server renders the stored block against the page's document, not the item.
 */
export function withBoundProps<C extends ComponentType<BlockComponentProps>>(component: C): C {
  boundPropsComponents.add(component)
  return component
}

export const readsBoundProps = (component: unknown): boolean =>
  typeof component === 'function' && boundPropsComponents.has(component)

/** Marks a block component that must render on the server in the canvas, even if the canvas can import it. */
export function renderOnServer<C extends ComponentType<BlockComponentProps>>(component: C): C {
  serverComponents.add(component)
  return component
}

/** An async function component (a server component that loads data). */
export const isAsyncComponent = (component: unknown): boolean =>
  typeof component === 'function' && Object.prototype.toString.call(component) === '[object AsyncFunction]'

/** The canvas renders this component on the server: it is marked, or it is an async function. */
export const rendersOnServer = (component: unknown): boolean =>
  typeof component === 'function' && (serverComponents.has(component) || isAsyncComponent(component))
