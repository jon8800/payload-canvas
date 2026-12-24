import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'

const nextConfig: NextConfig = {
  output: 'standalone',
  // Compression belongs to the reverse proxy (see "Deploying" in packages/payload-canvas/README.md).
  // Next's built-in gzip leaks one 'drain' listener per backpressure event on streamed HTML
  // (the large admin and builder pages), which logs MaxListenersExceededWarning in production.
  compress: false,
  experimental: {
    // The app has several root layouts, so the site's 404 page is app/global-not-found.tsx.
    // Without it a direct request for an unknown URL gets Next's blank error shell.
    globalNotFound: true,
  },
  transpilePackages: ['payload-canvas'],
  // @feature:reviews
  // The Google reviews scraper loads native code (impit). Keep it out of the bundle.
  serverExternalPackages: ['impit', 'google-maps-review-scraper'],
  // @end:reviews
  // The website builder compiles Tailwind classes on save. Standalone output must ship the CSS
  // entry and the stylesheets it imports.
  outputFileTracingIncludes: {
    '/*': [
      './src/app/\\(frontend\\)/globals.css',
      './node_modules/tailwindcss/package.json',
      './node_modules/tailwindcss/*.css',
      './node_modules/tw-animate-css/package.json',
      './node_modules/tw-animate-css/dist/*.css',
      './node_modules/shadcn/package.json',
      './node_modules/shadcn/dist/tailwind.css',
    ],
  },
  // MCP sign-in (OAuth): AI clients look for these root URLs. Payload endpoints cannot serve them.
  async rewrites() {
    return [
      { source: '/.well-known/oauth-authorization-server', destination: '/api/mcp/oauth/metadata' },
      { source: '/.well-known/oauth-protected-resource', destination: '/api/mcp/oauth/resource' },
      { source: '/.well-known/oauth-protected-resource/api/mcp', destination: '/api/mcp/oauth/resource' },
    ]
  },
  // The approval screen must not load inside another site's frame.
  async headers() {
    return [
      {
        source: '/admin/mcp-:view',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ]
  },
  sassOptions: {
    includePaths: [
      path.resolve(import.meta.dirname, 'node_modules', '@payloadcms', 'ui', 'dist', 'scss'),
    ],
  },
}

const config = withPayload(nextConfig)

// Payload sends `Critical-CH` with every response, so Chrome and Edge request each page twice on a
// first visit. Only the admin reads the color scheme on the server, so only the admin sends it.
const payloadHeaders = config.headers
config.headers = async () =>
  ((await payloadHeaders?.()) ?? []).map((rule) =>
    rule.source === '/:path*' && rule.headers.some((header) => header.key === 'Critical-CH') ? { ...rule, source: '/admin/:path*' } : rule,
  )

export default config
