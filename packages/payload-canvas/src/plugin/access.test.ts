import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PayloadRequest } from 'payload'

import { classesCollection } from '../classes/collection'
import { themeGlobal } from '../theme/global'
import { savedSectionsCollection } from './sections'

const reqOf = (user: unknown) => ({ user, payload: { config: { admin: { user: 'users' } } } }) as unknown as PayloadRequest
const admin = reqOf({ id: 1, collection: 'users' })
const customer = reqOf({ id: 2, collection: 'customers' })
const agent = reqOf({ id: 3, collection: 'payload-mcp-api-keys', _mcpKey: { keyId: 3 } })

describe('default access to shared design', () => {
  const rules = {
    'theme update': themeGlobal({}).access!.update!,
    ...Object.fromEntries(
      (['read', 'create', 'update', 'delete'] as const).flatMap((operation) => [
        [`classes ${operation}`, classesCollection('builder-classes').access![operation]!],
        [`sections ${operation}`, savedSectionsCollection({ slug: 'builder-sections', blocks: [] }).access![operation]!],
      ]),
    ),
  }
  for (const [name, rule] of Object.entries(rules)) {
    it(`${name}: admin users and MCP keys, not the users of another login`, async () => {
      assert.equal(await rule({ req: admin } as never), true)
      assert.equal(await rule({ req: agent } as never), true)
      assert.equal(await rule({ req: customer } as never), false)
      assert.equal(await rule({ req: reqOf(null) } as never), false)
    })
  }
})
