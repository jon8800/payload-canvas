// Forms without JavaScript: the site's `<form>` posts natively (`method="post"`, multipart) to a
// route of the app, which turns the form data into the same submission the site's script sends
// (`noScriptSubmission`), creates it with the Local API as the visitor, and redirects (303) back
// to the page with the result in the query (`formResultSearch`). The page reads it
// (`readFormResult`) and shows the confirmation or the problems. Pure and client-safe.

import { HONEYPOT_NAME } from './spamSettings'
import type { SubmissionRow } from './submission'

export * from './noScriptResult'

/** A file of the post, as Payload's `req.files` holds it. */
export type PostedFile = { name: string; data: Buffer; mimetype: string; size: number }

type FieldLike = { blockType?: string | null; name?: string | null }

/** True when the text holds a control character (a line break someone put in an address). */
const hasControlCharacter = (text: string) => [...text].some((char) => char.charCodeAt(0) < 0x20)

/**
 * A path on this site to come back to: starts with one "/", no scheme or host, no backslashes.
 * Anything else (an outside address someone put in the post) becomes "/".
 */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || hasControlCharacter(value)) return '/'
  return value.split('#')[0]!.split('?')[0] || '/'
}

/** A posted file part: a `File` with a name (an empty file input posts one without). */
const isPostedFile = (value: FormDataEntryValue): value is File => typeof value !== 'string' && value.name !== '' && value.size > 0

/**
 * The submission a native post of the form holds, as the site's script sends it: one answer per
 * named field (several values joined with ", "; a ticked box is "true"), the files of each file
 * field (its answer is left to the upload hook), and the honeypot's value.
 */
export async function noScriptSubmission(
  fields: readonly FieldLike[],
  data: Pick<FormData, 'getAll'>,
): Promise<{ submissionData: SubmissionRow[]; files: Record<string, PostedFile[]>; honeypot: string }> {
  const submissionData: SubmissionRow[] = []
  const files: Record<string, PostedFile[]> = {}
  for (const field of fields) {
    const name = field.name
    if (!name || field.blockType === 'message') continue
    const values = data.getAll(name)
    if (field.blockType === 'file') {
      const posted = values.filter(isPostedFile)
      if (posted.length > 0) {
        files[name] = await Promise.all(
          posted.map(async (file) => ({ name: file.name, data: Buffer.from(await file.arrayBuffer()), mimetype: file.type || 'application/octet-stream', size: file.size })),
        )
      }
      continue
    }
    const texts = values.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean)
    if (texts.length === 0) continue
    const tick = field.blockType === 'checkbox' || field.blockType === 'consent'
    submissionData.push({ field: name, value: tick ? 'true' : texts.join(', ') })
  }
  const honeypot = data.getAll(HONEYPOT_NAME).find((v): v is string => typeof v === 'string') ?? ''
  return { submissionData, files, honeypot }
}

/**
 * The problems and message of a refused submission (Payload's ValidationError rows, else the
 * error's message), for the result. Unknown errors get a general message, never their text.
 */
export function refusalOf(error: unknown): { message: string; problems: string[] } {
  const problems = ((error as { data?: { errors?: Array<{ message?: unknown }> } } | null)?.data?.errors ?? []).flatMap((e) => (typeof e.message === 'string' && e.message ? [e.message] : []))
  const isPublic = (error as { isPublic?: unknown } | null)?.isPublic === true || problems.length > 0
  const message = isPublic && error instanceof Error && error.message ? error.message : 'Your message was not sent. Please try again later.'
  return { message: problems.length > 0 ? 'Your message was not sent. Check the problems below.' : message, problems: [...new Set(problems)] }
}
