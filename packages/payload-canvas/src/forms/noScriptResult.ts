// The result of a post without JavaScript, in the page's address: the names, writing and reading it.
// Apart from noScript.ts, which handles files on the server, so browsers do not load its Buffer.

/** The hidden input with the form's id. */
export const NO_SCRIPT_FORM_INPUT = '_form'
/** The hidden input with the page path to come back to. */
export const NO_SCRIPT_RETURN_INPUT = '_return'

/** Query keys of the result: `form-result` ("sent" or "error"), the form id, the message and the problems. */
export const FORM_RESULT_PARAM = 'form-result'
const FORM_PARAM = 'form-id'
const MESSAGE_PARAM = 'form-message'
const PROBLEM_PARAM = 'form-problem'

/** The result of a no-JavaScript post, as the page shows it. */
export type FormResult = { form: string; status: 'sent' | 'error'; message?: string; problems?: string[] }

/** The element id of a form's result on the page, for the redirect's `#…`. */
export const formResultAnchor = (form: string | number) => `form-${String(form)}`

/** The query (with `?`) and the anchor of a result. Texts are cut, so the address stays short. */
export function formResultSearch(result: FormResult): string {
  const params = new URLSearchParams({ [FORM_RESULT_PARAM]: result.status, [FORM_PARAM]: result.form })
  if (result.message) params.set(MESSAGE_PARAM, result.message.slice(0, 300))
  for (const problem of (result.problems ?? []).slice(0, 10)) params.append(PROBLEM_PARAM, problem.slice(0, 200))
  return `?${params.toString()}#${formResultAnchor(result.form)}`
}

/**
 * A page address without a no-JavaScript result in it (its query keys and its `#form-…` anchor), so
 * a submission sent from a result view records the page itself. Works on paths and full addresses.
 */
export function withoutFormResult(address: string): string {
  if (!address.includes(FORM_RESULT_PARAM)) return address
  const [rest = '', hash = ''] = address.split('#')
  const [path = '', query = ''] = rest.split('?')
  const params = new URLSearchParams(query)
  for (const key of [FORM_RESULT_PARAM, FORM_PARAM, MESSAGE_PARAM, PROBLEM_PARAM]) params.delete(key)
  const search = params.toString()
  return `${path}${search ? `?${search}` : ''}${hash && !hash.startsWith('form-') ? `#${hash}` : ''}`
}

/** The result in a page's query, or null. Takes `URLSearchParams` or Next's `searchParams` object. */
export function readFormResult(query: URLSearchParams | Record<string, string | string[] | undefined>): FormResult | null {
  const all = (key: string): string[] => {
    if (query instanceof URLSearchParams) return query.getAll(key)
    const value = query[key]
    return Array.isArray(value) ? value : value === undefined ? [] : [value]
  }
  const status = all(FORM_RESULT_PARAM)[0]
  const form = all(FORM_PARAM)[0]
  if ((status !== 'sent' && status !== 'error') || !form) return null
  const message = all(MESSAGE_PARAM)[0]
  const problems = all(PROBLEM_PARAM).filter(Boolean)
  return { form, status, ...(message ? { message } : {}), ...(problems.length > 0 ? { problems } : {}) }
}
