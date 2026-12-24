import type { Metadata } from 'next'

import { GeistMono, GeistSans } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

import { getServerSideURL } from '@/utilities/getURL'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { AbTestScript, ClassesStyle, ThemeStyle } from 'payload-canvas/react/server'
import config from '@payload-config'
import { getPayload } from 'payload'

import './globals.css'

/**
 * The document shell only. Each page renders its own frame (header part, content, footer part)
 * through `SiteFrame`, so all builder layouts on a page share one stylesheet.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const payload = await getPayload({ config })
  return (
    <html className={cn(GeistSans.variable, GeistMono.variable)} lang="en">
      <head>
        <ThemeStyle payload={payload} />
        {/* The editable classes: after the site's CSS and the theme, before each page's CSS. */}
        <ClassesStyle payload={payload} />
        {/* A/B tests: counts goals that visitors reach on another page. Nothing without such a test. */}
        <AbTestScript payload={payload} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}

export const metadata: Metadata = {
  metadataBase: new URL(getServerSideURL()),
  openGraph: mergeOpenGraph(),
  twitter: {
    card: 'summary_large_image',
  },
}
