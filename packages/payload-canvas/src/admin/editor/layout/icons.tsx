// Icons for the layout and the top bar that the shared set (icons.tsx) does not have yet. Same grid
// as the shared set: 16 px, 1.5 px stroke, `currentColor`.

import type { ReactNode } from 'react'

const PATHS = {
  // A side panel: its column filled while it shows, empty while it is hidden.
  panelLeftShown: (
    <>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M6.25 2.75v10.5" />
      <path d="M2.75 4.25a.5.5 0 0 1 .5-.5h2.25v8.5H3.25a.5.5 0 0 1-.5-.5z" fill="currentColor" stroke="none" opacity="0.45" />
    </>
  ),
  panelLeftHidden: (
    <>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M6.25 2.75v10.5" />
    </>
  ),
  panelRightShown: (
    <>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M9.75 2.75v10.5" />
      <path d="M13.25 4.25a.5.5 0 0 0-.5-.5H10.5v8.5h2.25a.5.5 0 0 0 .5-.5z" fill="currentColor" stroke="none" opacity="0.45" />
    </>
  ),
  panelRightHidden: (
    <>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M9.75 2.75v10.5" />
    </>
  ),
  // Unpublish: the site (a globe), struck through.
  globeOff: (
    <>
      <path d="M12.6 11.9A6 6 0 0 0 4.1 3.4M2.9 5A6 6 0 0 0 11 13.1" />
      <path d="M2 8h4.25M9.75 8H14M8 2c1 1 1.7 2.1 2.1 3.3" />
      <path d="m2.25 2.25 11.5 11.5" />
    </>
  ),
} satisfies Record<string, ReactNode>

export type LayoutIconName = keyof typeof PATHS

export function LayoutIcon({ name, size = 16 }: { name: LayoutIconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      viewBox="0 0 16 16"
      width={size}
    >
      {PATHS[name]}
    </svg>
  )
}
