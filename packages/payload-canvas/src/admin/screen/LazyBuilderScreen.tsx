'use client'

import dynamic from 'next/dynamic'

/**
 * The editor in chunks of its own. Every admin page is one Next route, and a page downloads the
 * client components its modules import statically: without this, the Users list loaded the whole
 * editor too. The server still renders the editor's HTML, with its chunks and styles preloaded.
 */
export const BuilderScreen = dynamic(() => import('./BuilderScreen').then((module) => module.BuilderScreen))
