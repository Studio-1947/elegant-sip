import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { users } from '../db/schema-commerce.js'
import { STAFF_IDLE_SECONDS, redis } from '../lib/sessions.js'

/* Staff sessions end after 12 hours without admin use, whatever their 30-day expiry. */

const EMAIL = `idle-${Date.now()}@example.test`
const PASSWORD = 'correct-horse-battery'

let app: FastifyInstance
let available = true

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  app = await buildApp()
  await app.ready()
})

afterAll(async () => {
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

const keyFor = (token: string) => `session:${createHash('sha256').update(token).digest('hex')}`

describe('staff idle timeout', () => {
  it('stamps staff use without extending the session, and ends it after 12 idle hours', async () => {
    if (!available) return
    await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: 'Idle staff', email: EMAIL, password: PASSWORD } })
    await db.update(users).set({ role: 'manager' }).where(eq(users.email, EMAIL))
    const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: EMAIL, password: PASSWORD } })
    const token = login.cookies.find((c) => c.name === 'es_session')!.value
    const cookie = `es_session=${token}`
    const get = (url: string) => app.inject({ method: 'GET', url, headers: { cookie } })

    const ttlBefore = await redis.ttl(keyFor(token))
    expect((await get('/v1/admin/config')).statusCode).toBe(200)
    const stamped = JSON.parse((await redis.get(keyFor(token)))!) as { staffSeenAt?: number }
    expect(stamped.staffSeenAt).toBeGreaterThan(Date.now() - 60_000)
    expect(await redis.ttl(keyFor(token))).toBeLessThanOrEqual(ttlBefore)

    // Last used just over 12 hours ago.
    const idle = { ...stamped, staffSeenAt: Date.now() - STAFF_IDLE_SECONDS * 1000 - 1000 }
    await redis.set(keyFor(token), JSON.stringify(idle), 'KEEPTTL')

    const refused = await get('/v1/admin/config')
    expect(refused.statusCode).toBe(401)
    expect(refused.json().type).toContain('session_idle')
    expect(await redis.exists(keyFor(token))).toBe(0)
    expect((await get('/v1/auth/me')).json().user).toBeNull()
  })
})
