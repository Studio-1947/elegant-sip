import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { can, type UserRole } from '@elegantsip/shared'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { users } from '../db/schema-commerce.js'
import { redis } from '../lib/sessions.js'
import { adminRouteRegistry } from './admin.js'

/*
 * Every admin route, called as signed-out, customer, manager and Super admin.
 *
 * The route list comes from admin.ts's registry, so a route added later joins
 * this matrix automatically. Path parameters are filled with values that match
 * nothing, and no body is sent: the permission check runs before validation, so
 * a refused caller gets 401/403 and an allowed one gets past it (400/404/200).
 * Nothing is created or changed.
 */

const PASSWORD = 'correct-horse-battery'
const TAG = `perm-${Date.now()}`

let app: FastifyInstance
let available = true
const cookies: Record<'anonymous' | 'customer' | 'manager' | 'admin', string> = { anonymous: '', customer: '', manager: '', admin: '' }

const FILL: Record<string, string> = {
  number: 'ES-00000000-NOPE0',
  id: '00000000-0000-4000-8000-000000000000',
  slug: 'no-such-tea-for-permission-tests',
  size: '1 g',
}

const urlFor = (pattern: string) => `${pattern.replace(/:([a-zA-Z]+)/g, (_, name: string) => encodeURIComponent(FILL[name] ?? 'x'))}`

async function signIn(role: UserRole) {
  const email = `${TAG}.${role}@example.test`
  await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: `Perm ${role}`, email, password: PASSWORD } })
  if (role !== 'customer') await db.update(users).set({ role }).where(eq(users.email, email))
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PASSWORD } })
  return `es_session=${login.cookies.find((c) => c.name === 'es_session')!.value}`
}

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  app = await buildApp()
  await app.ready()
  cookies.customer = await signIn('customer')
  cookies.manager = await signIn('manager')
  cookies.admin = await signIn('admin')
})

afterAll(async () => {
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

describe('admin permission matrix', () => {
  it('knows every admin route and each declares a permission', () => {
    if (!available) return
    expect(adminRouteRegistry.size).toBeGreaterThan(45)
    for (const [route, permission] of adminRouteRegistry) {
      expect(route, 'every registered staff route lives under /v1/admin').toMatch(/^[A-Z]+ \/v1\/admin\//)
      expect(permission, route).toBeTruthy()
    }
  })

  it('enforces the shared map for signed-out, customer, manager and Super admin', async () => {
    if (!available) return
    const failures: string[] = []
    for (const [route, permission] of adminRouteRegistry) {
      const [method, pattern] = route.split(' ') as ['GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', string]
      const url = urlFor(pattern)
      for (const who of ['anonymous', 'customer', 'manager', 'admin'] as const) {
        const res = await app.inject({ method, url, headers: cookies[who] ? { cookie: cookies[who] } : {} })
        const status = res.statusCode
        const expected = who === 'anonymous' ? 401 : who === 'customer' ? 403 : can(who, permission) ? 'allowed' : 403
        const ok = expected === 'allowed' ? status !== 401 && status !== 403 && status < 500 : status === expected
        if (!ok) failures.push(`${who} ${route} (${permission}): got ${status}, expected ${expected}`)
      }
    }
    expect(failures).toEqual([])
  })

  it('tells a manager who can do what they were refused', async () => {
    if (!available) return
    const res = await app.inject({ method: 'GET', url: '/v1/admin/settings', headers: { cookie: cookies.manager } })
    expect(res.statusCode).toBe(403)
    expect(res.json().detail).toContain('Super admin')
  })
})
