'use client'

import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

import { AB_CSS, AB_FILL_SCRIPT, AB_PICK_SCRIPT } from '../../abtests/scripts'
import { AB_ANALYTICS_EVENT, AB_FORM_EVENT, versionLetter, type AbTestLive } from '../../abtests/shared'
import { chooseVersion, chosenByScript, countGoal, countView, pushToDataLayer, rememberGoal, type AbChoice } from '../../abtests/visitor'

/** Plain data and rendered blocks: the server component `RenderLayout` renders this one. */
export type AbTestProps = {
  test: AbTestLive
  /** The rendered blocks of each version, in order. */
  versions: ReactNode[]
}

const subscribe = () => () => {}

/** `useLayoutEffect` warns on the server in older React, and has nothing to do there. */
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Links and buttons. Tabs, arrows and close buttons only move around in the test. */
const CLICKABLE = 'a[href],button,[role="button"],input[type="submit"]'
const ONLY_CONTROLS = '[role="tab"],[data-popup-close],[data-carousel-control],[data-tabs-pause]'

/** The elements that have a box: an element with `display: contents` gives those inside it. */
function boxesOf(element: Element): Element[] {
  return getComputedStyle(element).display === 'contents' ? [...element.children].flatMap(boxesOf) : [element]
}

/**
 * A running A/B test on the site. The server's HTML holds every version: version A as normal HTML
 * (for search engines and without JavaScript), the others in `<template>` elements, which load and
 * run nothing. The inline scripts choose and show one version before the browser paints
 * (abtests/scripts.ts). React then takes over only that version, so nothing of the others ever
 * runs, and counts: one view when the test comes on screen, one goal.
 */
export function AbTest({ test, versions }: AbTestProps) {
  const root = useRef<HTMLDivElement>(null)
  // True on the server and while React takes over the server's HTML; the markup stays that way.
  const hydrating = useSyncExternalStore(subscribe, () => false, () => true)
  const [fromServer] = useState(hydrating)
  const onServer = typeof window === 'undefined'
  const [choice] = useState<AbChoice>(() => {
    const first: AbChoice = { v: test.versions[0]! }
    if (onServer) return first
    // Without the script's choice (a security policy blocked it) the page shows version A, uncounted.
    return fromServer ? (chosenByScript(test) ?? first) : chooseVersion(test)
  })
  const shown = Math.max(0, test.versions.indexOf(choice.v))
  const counts = choice.n === 1

  // What the server sent of the other versions goes: nothing hidden stays in the page. A video
  // gets its poster (it waits in an attribute, so a hidden video loads no picture).
  useBeforePaint(() => {
    const element = root.current
    if (!element) return
    for (const box of element.querySelectorAll(':scope > [data-ab-i]')) {
      if (box.getAttribute('data-ab-i') !== String(shown)) box.replaceChildren()
    }
    for (const video of element.querySelectorAll<HTMLVideoElement>('video[data-ab-poster]')) {
      if (!video.poster) video.poster = video.dataset.abPoster ?? ''
    }
  }, [shown])

  useEffect(() => {
    const element = root.current
    if (!element) return
    const version = test.versions[shown]!
    const tellAnalytics = () => {
      if (!test.flags.includes('e')) return
      const detail = { ab_test: test.name, ab_version: versionLetter(shown) }
      pushToDataLayer({ event: 'ab_test', ...detail })
      window.dispatchEvent(new CustomEvent(AB_ANALYTICS_EVENT, { detail }))
    }
    if (!counts) return
    rememberGoal(test, version)

    const seen = () => {
      countView(test, version)
      tellAnalytics()
    }
    let observer: IntersectionObserver | undefined
    const boxes = [...element.querySelectorAll(':scope > [data-ab-i]')].flatMap(boxesOf)
    if (boxes.length === 0 || !window.IntersectionObserver) seen()
    else {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer?.disconnect()
        seen()
      })
      for (const box of boxes) observer.observe(box)
    }

    // Captured, so a component that stops the event does not stop the count.
    const goal = () => countGoal(test, version)
    const options = { capture: true }
    const onClick = (event: Event) => {
      // The middle button opens a link in a new tab. The right one opens a menu.
      if (event.type === 'auxclick' && (event as MouseEvent).button !== 1) return
      const target = event.target instanceof Element ? event.target : null
      if (test.kind === 'block') {
        if (target?.closest(`[data-ab-goal~="${CSS.escape(test.key)}"]`)) goal()
        return
      }
      const control = target?.closest(CLICKABLE)
      if (control && element.contains(control) && !control.closest(ONLY_CONTROLS)) goal()
    }
    // A form of the site that posts without JavaScript. The builder's forms report when they were sent.
    const onSubmit = (event: Event) => {
      if (!event.defaultPrevented && event.target instanceof HTMLFormElement && event.target.method === 'post') goal()
    }
    if (test.kind === 'click' || test.kind === 'block') {
      document.addEventListener('click', onClick, options)
      document.addEventListener('auxclick', onClick, options)
    }
    if (test.kind === 'form') {
      document.addEventListener(AB_FORM_EVENT, goal)
      window.addEventListener('submit', onSubmit)
    }
    return () => {
      observer?.disconnect()
      document.removeEventListener('click', onClick, options)
      document.removeEventListener('auxclick', onClick, options)
      document.removeEventListener(AB_FORM_EVENT, goal)
      window.removeEventListener('submit', onSubmit)
    }
  }, [test, shown, counts])

  return (
    <div
      ref={root}
      data-ab={test.key}
      data-abv={test.versions.join(' ')}
      data-abs={test.split.join(' ')}
      data-abf={test.flags || undefined}
      // The inline script sets it before React runs.
      data-ab-on={shown || undefined}
      suppressHydrationWarning
    >
      <style href="builder-ab-test" precedence="default">
        {AB_CSS}
      </style>
      {versions.map((content, i) => {
        // The same place in every render, so React keeps the shown version's elements.
        const blocks = <Fragment key="blocks">{content}</Fragment>
        if (onServer && i > 0) {
          return (
            <div key={test.versions[i]} data-ab-i={i}>
              <template>{blocks}</template>
            </div>
          )
        }
        if (!onServer && i !== shown) {
          // An empty box in the browser. React leaves the server's HTML in it alone; the effect above clears it.
          return <div key={test.versions[i]} data-ab-i={i} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '' }} />
        }
        // One child, as in the server's `<template>`: `useId` counts the places, so with more children
        // the ids in a form or tabs would not match the server's HTML.
        if (i > 0) {
          return (
            <div key={test.versions[i]} data-ab-i={i} suppressHydrationWarning>
              {blocks}
            </div>
          )
        }
        return (
          <div key={test.versions[i]} data-ab-i={i} suppressHydrationWarning>
            {fromServer ? <script key="pick" dangerouslySetInnerHTML={{ __html: AB_PICK_SCRIPT }} suppressHydrationWarning /> : null}
            {blocks}
            {/* Ends the text the script turns version A into (see AB_PICK_SCRIPT). */}
            {fromServer ? <noscript key="end" /> : null}
          </div>
        )
      })}
      {fromServer ? <script dangerouslySetInnerHTML={{ __html: AB_FILL_SCRIPT }} suppressHydrationWarning /> : null}
    </div>
  )
}
