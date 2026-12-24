// The files `payload-canvas init` writes.

export const STYLES = `@import "tailwindcss";

/* Defaults. The Theme global (admin > Theme) overrides them. */
:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --primary: oklch(0.55 0.2 260);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);
  --accent-foreground: oklch(0.205 0 0);
  --border: oklch(0.922 0 0);
  --radius: 0.625rem;
}

@theme {
  --font-sans: ui-sans-serif, system-ui, sans-serif; /* the theme's body font replaces it */
  --font-heading: var(--font-sans); /* \`font-heading\`; the theme's heading font replaces it */
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-border: var(--border);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
`

export const POSTCSS_CONFIG = `export default {
  plugins: { '@tailwindcss/postcss': {} },
}
`

export const pagesCollection = (slug: string, name: string): string => `import type { CollectionConfig } from 'payload'

export const ${name}: CollectionConfig = {
  slug: '${slug}',
  admin: { useAsTitle: 'title' },
  access: {
    // Signed-in users see drafts. Visitors see published pages only.
    read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
  },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'slug', type: 'text', required: true, unique: true, index: true },
  ],
}
`

export const pluginCall = ({ collection, css, media, forms }: { collection: string; css: string; media: boolean; forms: boolean }): string => `// Keep websiteBuilder last: it must see the fields other plugins move.
websiteBuilder({
  collections: { ${/^[a-z]\w*$/i.test(collection) ? collection : `'${collection}'`}: { url: (doc) => \`/\${doc.slug}\` } },
  blocks: ${forms ? '[...' : ''}defaultBlocks({ ${media ? "mediaCollection: 'media', " : ''}linkCollections: ['${collection}'] })${forms ? ', ...formBlocks()]' : ''},
${forms ? '  // Forms: build them on a page, or in the Forms collection.\n  forms: true,\n' : ''}  css: { entry: '${css}' },
  // Pages are static: the plugin clears them when content they show is published or deleted.
  staticPages: true,
})`

export const canvasLayout = (css: string): string => `import { ThemeStyle } from 'payload-canvas/react/server'
import config from '@payload-config'
import { getPayload } from 'payload'
import type { ReactNode } from 'react'

import '${css}'

// The builder's canvas: your site's CSS without its header and footer.
export default function CanvasLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      {/* The same body classes as your site's layout. */}
      <body className="font-sans antialiased">
        <ThemeStyle payload={getPayload({ config })} live />
        {children}
      </body>
    </html>
  )
}
`

/** Not written into the template: the package build would take the line for an import of its own. */
const ACTIONS = './actions'
const CLIENT = './canvas-client'

export const canvasPage = (forms = false): string => forms ? `import { builderCanvas } from '${ACTIONS}'
import { CanvasClient } from '${CLIENT}'

// Keep this a server component: Next then finds the client components of server-rendered blocks.
export default function CanvasPage() {
  return <CanvasClient server={builderCanvas} />
}
` : `import { BuilderCanvas } from 'payload-canvas/react/canvas'

import { builderCanvas } from '${ACTIONS}'

// Keep this a server component: Next then finds the client components of server-rendered blocks.
// Blocks of your own need their components here too, through a small 'use client' component that
// renders <BuilderCanvas components={…} server={server} />.
export default function CanvasPage() {
  return <BuilderCanvas server={builderCanvas} />
}
`

export const canvasActions = (components?: string): string => components ? `'use server'

import config from '@payload-config'
import { FORM_SETTINGS_REGION } from 'payload-canvas/forms'
import { LayoutOutlet } from 'payload-canvas/react'
import { createCanvasServer, type CanvasServerRequest } from 'payload-canvas/react/server'

import { blockComponents } from '${components}'

const canvas = createCanvasServer({
  config,
  components: blockComponents,
  // The form builder (Forms collection): the form around its fields.
  frame: ({ document, doc, region }) =>
    document.collection === 'forms' ? (
      <main className="mx-auto w-full max-w-2xl px-6 py-12">
        <LayoutOutlet className="flex flex-wrap gap-x-4 gap-y-5" />
        <div className="pt-5">
          {region(
            FORM_SETTINGS_REGION,
            <span className="inline-flex min-h-11 items-center rounded-md bg-primary px-6 font-medium text-primary-foreground">{String(doc.submitButtonLabel || 'Send')}</span>,
          )}
        </div>
      </main>
    ) : null,
})

export async function builderCanvas(request: CanvasServerRequest) {
  return canvas(request)
}
` : `'use server'

import config from '@payload-config'
import { createCanvasServer, type CanvasServerRequest } from 'payload-canvas/react/server'

const canvas = createCanvasServer({ config })

export async function builderCanvas(request: CanvasServerRequest) {
  return canvas(request)
}
`

export const siteLayout = (css: string): string => `import { BuilderHead } from 'payload-canvas/react/server'
import config from '@payload-config'
import { getPayload } from 'payload'
import type { ReactNode } from 'react'

import '${css}'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <BuilderHead payload={getPayload({ config })} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}
`

export const pageRoute = (collection: string, components?: string): string => `import { BuilderPage, loadPage } from 'payload-canvas/react/server'
import config from '@payload-config'
import { draftMode } from 'next/headers'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
${components ? `\nimport { blockComponents } from '${components}'\n` : ''}
type Props = { params: Promise<{ slug: string }> }

// No page at build time: each one is made on its first visit and kept until its content changes
// (\`staticPages\` in websiteBuilder).
export function generateStaticParams() {
  return []
}

export default async function Page({ params }: Props) {
  const { slug } = await params
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config })
  const page = await loadPage(payload, { collection: '${collection}', slug, draft })
  if (!page) notFound()
  return <BuilderPage payload={payload} collection="${collection}" doc={page} draft={draft}${components ? ' components={blockComponents}' : ''} />
}
`
