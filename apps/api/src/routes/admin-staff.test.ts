import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { and, count, desc, eq, isNull, like } from 'drizzle-orm'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { adminAuditEvents, users } from '../db/schema-commerce.js'
import { redis } from '../lib/sessions.js'

/* Staff accounts: roles, deactivation, the last-Super-admin rule and the audit trail. */

const TAG = `staff-${Date.now()}`
const PASSWORD = 'correct-horse-battery'

/*
 * The dev database holds many test Super admins, so "the last one" can never
 * happen there. This file's count looks only at its own accounts; the lock,
 * transaction and route logic are the real ones.
 */
vi.mock('../lib/staff.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/staff.js')>()
  return {
    ...original,
    activeSuperAdmins: async (tx: Pick<typeof db, 'select'>) => {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), isNull(users.staffDeactivatedAt), like(users.email, `${TAG}.%`)))
      return n
    },
  }
})
vi.mock('../lib/email.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/email.js')>()),
  sendEmail: vi.fn(async () => ({ delivered: true })),
}))

let app: FastifyInstance
let available = true

interface Person {
  id: string
  email: string
  cookie: string
}

async function person(label: string, role: 'customer' | 'admin' | 'manager'): Promise<Person> {
  const email = `${TAG}.${label}@example.test`
  await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: `Staff ${label}`, email, password: PASSWORD } })
  if (role !== 'customer') await db.update(users).set({ role }).where(eq(users.email, email))
  return { ...(await signIn(email)), email }
}

async function signIn(email: string) {
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PASSWORD } })
  const user = await db.query.users.findFirst({ where: eq(users.email, email) })
  return { id: user!.id, cookie: `es_session=${login.cookies.find((c) => c.name === 'es_session')?.value ?? ''}` }
}

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, cookie: string, payload?: object) =>
  app.inject({ method, url: `/v1${url}`, headers: { cookie }, ...(payload ? { payload } : {}) })

/** The explicit staff-change rows (the generic request log writes its own row too). */
const auditActions = async (actorId: string) =>
  (await db.select({ action: adminAuditEvents.action, resource: adminAuditEvents.resource }).from(adminAuditEvents).where(eq(adminAuditEvents.actorId, actorId)).orderBy(desc(adminAuditEvents.occurredAt)))
    .filter((row) => row.action.startsWith('staff.'))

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

describe('staff accounts', () => {
  it('lists staff with labels the page can show, and only for Super admins', async () => {
    if (!available) return
    const boss = await person('lister', 'admin')
    const manager = await person('lister-mgr', 'manager')
    const list = (await call('GET', '/admin/staff', boss.cookie)).json()
    expect(list.staff.find((s: { id: string }) => s.id === manager.id)).toMatchObject({ role: 'manager', active: true })
    expect((await call('GET', '/admin/staff', manager.cookie)).statusCode).toBe(403)
  })

  it('promotes an existing customer, who then reaches the admin as a manager', async () => {
    if (!available) return
    const boss = await person('promoter', 'admin')
    const shopper = await person('shopper', 'customer')
    expect((await call('GET', '/admin/orders?limit=1', shopper.cookie)).statusCode).toBe(403)
    const res = await call('POST', '/admin/staff', boss.cookie, { email: shopper.email, role: 'manager' })
    expect(res.json()).toMatchObject({ created: false, member: { id: shopper.id, role: 'manager', active: true } })
    expect((await auditActions(boss.id))[0]?.action).toBe('staff.added manager')
    // Promotion signs them out; their next sign-in carries the role.
    expect((await call('GET', '/admin/orders?limit=1', shopper.cookie)).statusCode).toBe(401)
    const again = await signIn(shopper.email)
    expect((await call('GET', '/admin/orders?limit=1', again.cookie)).statusCode).toBe(200)
    expect((await call('GET', '/admin/settings', again.cookie)).statusCode).toBe(403)
    expect((await call('POST', '/admin/staff', boss.cookie, { email: shopper.email, role: 'manager' })).statusCode).toBe(409)
  })

  it('creates an account for a new email and invites them', async () => {
    if (!available) return
    const boss = await person('inviter', 'admin')
    const email = `${TAG}.newcomer@example.test`
    const res = (await call('POST', '/admin/staff', boss.cookie, { email, name: 'New Person', role: 'manager' })).json()
    expect(res).toMatchObject({ created: true, invited: true, member: { email, role: 'manager' } })
  })

  it('changes roles, but never your own and never the last active Super admin', async () => {
    if (!available) return
    const a = await person('role-a', 'admin')
    const m = await person('role-m', 'manager')
    expect((await call('PATCH', `/admin/staff/${a.id}`, a.cookie, { role: 'manager' })).statusCode).toBe(409)

    // m becomes a Super admin; their old session is gone at once.
    const up = await call('PATCH', `/admin/staff/${m.id}`, a.cookie, { role: 'admin' })
    expect(up.json().member.role).toBe('admin')
    expect((await auditActions(a.id))[0]?.action).toBe('staff.role_changed manager→admin')
    expect((await call('GET', '/admin/staff', m.cookie)).statusCode).toBe(401)
    const m2 = await signIn(m.email)

    // Two Super admins demoting each other at the same moment: one wins, one is refused.
    await db.update(users).set({ role: 'manager' }).where(like(users.email, `${TAG}.%`))
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, a.id))
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, m.id))
    const [x, y] = await Promise.all([
      call('PATCH', `/admin/staff/${m.id}`, a.cookie, { role: 'manager' }),
      call('PATCH', `/admin/staff/${a.id}`, m2.cookie, { role: 'manager' }),
    ])
    const codes = [x.statusCode, y.statusCode].sort()
    // The winner's demotion signs the loser out (401) or the guard refuses them (409).
    expect(codes[0]).toBe(200)
    expect([401, 403, 409]).toContain(codes[1])
    const supers = await db.select({ n: count() }).from(users).where(and(eq(users.role, 'admin'), like(users.email, `${TAG}.%`)))
    expect(supers[0].n).toBe(1)
  })

  it('deactivates at once and reactivation restores the old role', async () => {
    if (!available) return
    await db.update(users).set({ role: 'manager' }).where(and(like(users.email, `${TAG}.%`), eq(users.role, 'admin')))
    const boss = await person('deact-boss', 'admin')
    const m = await person('deact-m', 'manager')
    expect((await call('GET', '/admin/orders?limit=1', m.cookie)).statusCode).toBe(200)

    const off = await call('POST', `/admin/staff/${m.id}/deactivate`, boss.cookie)
    expect(off.json().member).toMatchObject({ active: false, role: 'manager' })
    expect((await auditActions(boss.id))[0]?.action).toBe('staff.deactivated manager')
    // The live session is gone, and signing in again gives a customer account.
    expect((await call('GET', '/admin/orders?limit=1', m.cookie)).statusCode).toBe(401)
    const back = await signIn(m.email)
    expect((await call('GET', '/admin/orders?limit=1', back.cookie)).statusCode).toBe(403)
    const me = (await app.inject({ method: 'GET', url: '/v1/auth/me', headers: { cookie: back.cookie } })).json()
    expect(me.user.role).toBe('customer')

    expect((await call('POST', `/admin/staff/${m.id}/reactivate`, boss.cookie)).json().member).toMatchObject({ active: true, role: 'manager' })
    const restored = await signIn(m.email)
    expect((await call('GET', '/admin/orders?limit=1', restored.cookie)).statusCode).toBe(200)

    // Not yourself.
    expect((await call('POST', `/admin/staff/${boss.id}/deactivate`, boss.cookie)).statusCode).toBe(409)

    /* Not the last active Super admin. `outsider` is a Super admin whose email
       falls outside this file's count, so `boss` is the last one it sees. */
    await db.update(users).set({ role: 'manager' }).where(and(like(users.email, `${TAG}.%`), eq(users.role, 'admin')))
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, boss.id))
    const outsider = await person('x', 'customer')
    const outsiderEmail = `outside-${TAG}@example.test`
    await db.update(users).set({ email: outsiderEmail, role: 'admin' }).where(eq(users.id, outsider.id))
    const actor = await signIn(outsiderEmail)
    expect((await call('POST', `/admin/staff/${boss.id}/deactivate`, actor.cookie)).json().type).toContain('last_super_admin')
    expect((await call('PATCH', `/admin/staff/${boss.id}`, actor.cookie, { role: 'manager' })).statusCode).toBe(409)
    // With a second Super admin, the same deactivation goes through.
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, m.id))
    expect((await call('POST', `/admin/staff/${boss.id}/deactivate`, actor.cookie)).statusCode).toBe(200)
  })
})
