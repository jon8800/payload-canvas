// Default access to what the whole site shares: the theme, the editable classes, saved sections.

import type { PayloadRequest } from 'payload'

type RequestUser = { collection?: unknown; _mcpKey?: unknown } | null | undefined

/** True for a signed-in user of the admin user collection (`admin.user`). A site's own login, such as customers, is not one. */
export function isAdminUser({ req }: { req: PayloadRequest }): boolean {
  const user = req.user as RequestUser
  if (!user) return false
  const adminUser = req.payload?.config?.admin?.user
  return !adminUser || !user.collection || user.collection === adminUser
}

/** `isAdminUser`, and MCP API keys: an admin makes them, and the toolkit limits what each may do. */
export function designAccess({ req }: { req: PayloadRequest }): boolean {
  return isAdminUser({ req }) || Boolean((req.user as RequestUser)?._mcpKey)
}
