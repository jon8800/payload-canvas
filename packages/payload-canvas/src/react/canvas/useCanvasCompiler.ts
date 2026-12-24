// The canvas's Tailwind: loads the site's CSS input, compiles the editable classes into a sheet of
// their own, and makes the compiler for the layout's classes. A theme save loads it all again.

import { useEffect, useMemo, useState } from 'react'

import { classNamesOf } from '../../classes/shared'
import { responseErrorMessage } from '../../core/responseError'
import type { CanvasCssInput, TailwindPlugins } from '../../css'
import { createCanvasCompiler, type CanvasCompiler } from '../../css/browser'
import type { CanvasInit } from '../../protocol'
import { THEME_CHANNEL } from '../../theme/config'
import { useCanvasClasses, useClassSheet } from './classes'
import { send } from './send'

type Compiler = { status: 'loading' } | { status: 'ready'; compiler: CanvasCompiler } | { status: 'failed' }

export function useCanvasCompiler(init: CanvasInit | null, givenPlugins: TailwindPlugins | undefined) {
  // The CSS endpoint comes from the admin, or from `?cssEndpoint=` when the page is opened alone.
  const cssEndpoint = init?.cssEndpoint ?? null
  const [compiler, setCompiler] = useState<Compiler>({ status: 'loading' })
  // Read once: a new object on every parent render does not compile again.
  const [plugins] = useState(givenPlugins)
  const [cssInput, setCssInput] = useState<CanvasCssInput | null>(null)
  // A theme save can add or rename design variables (`bg-brand`): load the CSS input again.
  const [themeSaves, setThemeSaves] = useState(0)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(THEME_CHANNEL)
    channel.addEventListener('message', () => setThemeSaves((n) => n + 1))
    return () => channel.close()
  }, [])
  useEffect(() => {
    const endpoint = cssEndpoint ?? new URLSearchParams(window.location.search).get('cssEndpoint')
    if (!endpoint) return
    let cancelled = false
    fetch(endpoint, { credentials: 'include', cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(await responseErrorMessage(res))
        const input = (await res.json()) as CanvasCssInput
        if (!cancelled) setCssInput(input)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setCompiler({ status: 'failed' })
        send({ type: 'error', message: `Canvas CSS failed to load: ${error instanceof Error ? error.message : String(error)}` })
      })
    return () => {
      cancelled = true
    }
  }, [cssEndpoint, themeSaves])

  // Editable classes: their own stylesheet, compiled from the latest drafts. The layout's CSS
  // leaves their names out, as the site's page CSS does.
  const dbClasses = useCanvasClasses(init ? (init.classesEndpoint ?? null) : null)
  const classSheet = useClassSheet(cssInput, dbClasses, plugins)
  const classNames = useMemo(() => classNamesOf(dbClasses ?? []), [dbClasses])
  const classesLoading = dbClasses === null
  const namesKey = useMemo(() => [...classNames].toSorted().join(' '), [classNames])
  // A fresh compiler for every new set of class names: a compiler outputs every class it ever
  // built, and a class name may have been built as a code `@utility` before.
  useEffect(() => {
    // Not before the class names are known: the first compiler would be thrown away at once.
    if (!cssInput || classesLoading) return
    let cancelled = false
    createCanvasCompiler(cssInput, plugins)
      .then((next) => {
        if (!cancelled) setCompiler({ status: 'ready', compiler: next })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setCompiler({ status: 'failed' })
        send({ type: 'error', message: `Canvas CSS failed to load: ${error instanceof Error ? error.message : String(error)}` })
      })
    return () => {
      cancelled = true
    }
  }, [cssInput, namesKey, classesLoading, plugins])

  // The classes' stylesheet first, so blocks never show without their classes.
  const ready = compiler.status === 'failed' || (compiler.status === 'ready' && (!init?.classesEndpoint || classSheet !== null))
  return { compiler, classSheet, classNames, ready }
}
