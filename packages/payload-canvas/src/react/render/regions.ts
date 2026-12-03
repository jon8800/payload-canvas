// Page regions on the site and in the canvas (the collection's `regions` option). Plain module:
// server components read these constants, so they must not live in a 'use client' file.

import type { ReactNode } from 'react'

/** The attribute that marks a region's element in the canvas. Its value is the region name. */
export const REGION_ATTRIBUTE = 'data-builder-region'

/** The attribute of the canvas element that holds the live layout inside the page frame. */
export const LAYOUT_ROOT_ATTRIBUTE = 'data-builder-layout'

/**
 * Marks the part of the page frame that shows a region: `region('header', <Header … />)`. In the
 * canvas it puts the region's attribute on the first element of `node` (no extra element), so the
 * editor can select it. On the site it returns `node` as it is.
 */
export type RegionMark = (name: string, node: ReactNode) => ReactNode

/** The site's `region`: the node as it is. Pass it to the page frame on the site. */
export const siteRegion: RegionMark = (_name, node) => node

/** Marks a frame part's element in the canvas. Its value is the collection of the part's document. */
export const PART_ATTRIBUTE = 'data-builder-part'
/** The id of the part's document. */
export const PART_ID_ATTRIBUTE = 'data-builder-part-id'
/** The name the editor shows for the part ("Header"). */
export const PART_LABEL_ATTRIBUTE = 'data-builder-part-label'

/** A builder document that the page frame shows around the layout, such as a site header. */
export type FramePart = {
  /** A builder collection (a collection in `websiteBuilder({ collections })`). */
  collection: string
  id: string | number
  /** The name the editor shows. Default: the collection's singular label. */
  label?: string
}

/**
 * Marks the part of the page frame that shows another builder document, such as a header or a
 * footer: `part({ collection: 'template-parts', id: header.id, label: 'Header' }, <RenderLayout … />)`.
 * In the canvas it puts the part's attributes on the first element of `node` (no extra element).
 * The editor shows the part read only, and a click on it offers to open the document in the
 * builder. On the site it returns `node` as it is.
 */
export type PartMark = (part: FramePart, node: ReactNode) => ReactNode

/** The site's `part`: the node as it is. Pass it to the page frame on the site. */
export const sitePart: PartMark = (_part, node) => node
