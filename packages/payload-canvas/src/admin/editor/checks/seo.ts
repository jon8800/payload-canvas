// Finds the search fields of a collection: the SEO plugin's `meta` group, or a site's own `seo` group. Pure.

import type { SeoFields } from './run'

type Field = { type?: string; name?: string; fields?: Field[]; tabs?: (Field & { fields: Field[] })[] }

/** Every named group at the top level of the data, also inside tabs, rows and collapsibles. */
function groups(fields: readonly Field[]): Field[] {
  return fields.flatMap((field): Field[] => {
    if (field.type === 'tabs') return (field.tabs ?? []).flatMap((tab) => (tab.name ? [tab] : groups(tab.fields)))
    if (field.type === 'group' && field.name) return [field]
    return field.name ? [] : groups(field.fields ?? [])
  })
}

const flat = (fields: readonly Field[]): Field[] => fields.flatMap((f) => (f.name ? [f] : flat([...(f.fields ?? []), ...(f.tabs ?? []).flatMap((t) => t.fields)])))

export function seoFieldsOf(fields: readonly unknown[]): SeoFields {
  const group = groups(fields as Field[]).find((f) => f.name === 'meta' || f.name === 'seo')
  const own = flat(group?.fields ?? [])
  const find = (types: string[], names: string[]) => own.find((f) => types.includes(f.type ?? '') && names.includes(f.name ?? ''))?.name ?? null
  const title = find(['text', 'textarea'], ['title', 'metaTitle'])
  const description = find(['text', 'textarea'], ['description', 'metaDescription'])
  return { group: title || description ? (group?.name ?? null) : null, title, description, image: find(['upload'], ['image', 'ogImage', 'metaImage']) }
}
