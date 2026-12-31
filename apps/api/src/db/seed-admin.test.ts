import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { verify } from '@node-rs/argon2'
import { eq } from 'drizzle-orm'
import { db, sql } from './client.js'
import { adminAuditEvents, users } from './schema-commerce.js'
import { redis } from '../lib/sessions.js'
import { seedAdmin } from './seed-admin.js'

/* The .env staff account, against the dev database. */

const EMAIL = `seed-admin.${Date.now()}@example.test`
const silent = { info: () => {}, error: () => {} }
const row = () => db.query.users.findFirst({ where: eq(users.email, EMAIL) })

let available = true

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
  }
})

afterAll(async () => {
  // The audit log is append-only and its rows hold the account, so an audited test account stays, like the staff tests'.
  if (available) await db.delete(users).where(eq(users.email, EMAIL)).catch(() => {})
  await sql.end()
  redis.disconnect()
})

describe('seedAdmin', () => {
  it('does nothing when unset', async () => {
    expect(await seedAdmin({}, silent)).toBe('skipped')
  })

  it('skips, without throwing, on a bad email or a short password', async () => {
    expect(await seedAdmin({ ADMIN_EMAIL: 'admin2', ADMIN_PASSWORD: 'long-enough-password' }, silent)).toBe('invalid')
    expect(await seedAdmin({ ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: 'admin@123' }, silent)).toBe('invalid')
  })

  it('creates, leaves alone, re-promotes and resets the password', async ({ skip }) => {
    if (!available) skip()
    const config = { ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: 'first-long-password' }

    expect(await seedAdmin(config, silent)).toBe('created')
    let user = await row()
    expect(user?.role).toBe('admin')
    expect(user?.emailVerifiedAt).not.toBeNull()

    expect(await seedAdmin(config, silent)).toBe('unchanged')

    await db.update(users).set({ role: 'customer' }).where(eq(users.email, EMAIL))
    expect(await seedAdmin({ ...config, ADMIN_PASSWORD: 'second-long-password' }, silent)).toBe('updated')
    user = await row()
    expect(user?.role).toBe('admin')
    expect(await verify(user!.passwordHash, 'second-long-password')).toBe(true)

    const actions = await db.select({ action: adminAuditEvents.action }).from(adminAuditEvents).where(eq(adminAuditEvents.actorId, user!.id))
    expect(actions.map((a) => a.action).sort()).toEqual([
      'staff.seeded_from_env created',
      'staff.seeded_from_env customer→admin',
      'staff.seeded_from_env password_reset',
    ])
  })

  it('leaves a Manager or a deactivated account as Settings → Staff left it', async ({ skip }) => {
    if (!available) skip()
    const config = { ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: 'third-long-password' }

    await db.update(users).set({ role: 'manager' }).where(eq(users.email, EMAIL))
    expect(await seedAdmin(config, silent)).toBe('kept')
    let user = await row()
    expect(user?.role).toBe('manager')
    expect(await verify(user!.passwordHash, 'third-long-password')).toBe(false)

    await db.update(users).set({ role: 'admin', staffDeactivatedAt: new Date() }).where(eq(users.email, EMAIL))
    expect(await seedAdmin(config, silent)).toBe('kept')
    user = await row()
    expect(user?.staffDeactivatedAt).not.toBeNull()
    expect(await verify(user!.passwordHash, 'third-long-password')).toBe(false)
  })
})
