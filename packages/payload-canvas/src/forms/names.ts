// The names of the form builder's field blocks. No imports: the running form in the browser reads them.

/** Prefix of the builder types: the form-builder block `text` is the builder type `formText`. */
export const FORM_FIELD_PREFIX = 'form'

/** Name of the form settings region. The app's form frame marks the submit button with it. */
export const FORM_SETTINGS_REGION = 'settings'

/** Library category of the form field blocks. */
export const FORM_FIELD_CATEGORY = 'Fields'

/** The builder type of a form-builder field block: `text` -> `formText`. */
export function formFieldType(slug: string): string {
  return `${FORM_FIELD_PREFIX}${slug.charAt(0).toUpperCase()}${slug.slice(1)}`
}

/** The form-builder block slug of a builder type: `formText` -> `text`. Null for other types. */
export function formFieldSlug(type: string): string | null {
  if (!type.startsWith(FORM_FIELD_PREFIX) || type.length === FORM_FIELD_PREFIX.length) return null
  const rest = type.slice(FORM_FIELD_PREFIX.length)
  return rest.charAt(0) === rest.charAt(0).toUpperCase() ? `${rest.charAt(0).toLowerCase()}${rest.slice(1)}` : null
}
