// Follows the browser's URL for `useSyncExternalStore`. `popstate` fires only for Back and Forward;
// a client-side navigation (`history.pushState`, as next/link does) fires the Navigation API's
// `currententrychange` instead, where the browser has that API.

type NavigationLike = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const navigationOf = (): NavigationLike | null => {
  const value = (globalThis as { navigation?: unknown }).navigation
  return value && typeof (value as NavigationLike).addEventListener === 'function' ? (value as NavigationLike) : null
}

/** Calls `onChange` after every change of the URL: Back and Forward, and client-side navigation. */
export function subscribeToUrl(onChange: () => void): () => void {
  const navigation = navigationOf()
  // Next's router calls `pushState` inside a React insertion effect, and the event fires at once:
  // an update scheduled there is an error ("useInsertionEffect must not schedule updates"). So
  // the update waits until the commit is over.
  const later = () => queueMicrotask(onChange)
  window.addEventListener('popstate', onChange)
  navigation?.addEventListener('currententrychange', later)
  return () => {
    window.removeEventListener('popstate', onChange)
    navigation?.removeEventListener('currententrychange', later)
  }
}
