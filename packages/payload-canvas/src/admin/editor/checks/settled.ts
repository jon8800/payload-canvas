/** Waits until `pending` says no, at most `limitMs`. False when it still says yes then. */
export async function settled(pending: () => boolean, limitMs: number): Promise<boolean> {
  const until = Date.now() + limitMs
  while (pending() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100))
  return !pending()
}
