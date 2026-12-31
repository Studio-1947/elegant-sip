import { randomBytes } from 'node:crypto'
import { hash } from '@node-rs/argon2'
import { asc, eq, inArray, sql } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { STAFF_ROLES, STAFF_ROLE_LABEL, isStaffRole, problemSchema, type StaffRole } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { adminAuditEvents, users } from '../db/schema-commerce.js'
import { env } from '../env.js'
import { sendEmail } from '../lib/email.js'
import { ApiError } from '../lib/problem.js'
import { destroyAllSessionsFor } from '../lib/sessions.js'
import { activeSuperAdmins } from '../lib/staff.js'
import { ARGON2, emailSchema, issueToken, isPlaceholderEmail } from './auth-shared.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Admin — staff accounts (Super admin only, `staff.manage`).
 *
 * Rules, all enforced here rather than in the page:
 *  - nobody changes their own role or deactivates themselves;
 *  - the last active Super admin can be neither demoted nor deactivated;
 *  - every change signs the person out everywhere, so it applies at once
 *    (admin.ts also re-reads the role on every request);
 *  - every change is written to the audit log, without names or emails.
 *
 * Deactivating keeps the role, so reactivating restores it. While deactivated
 * the account works as an ordinary customer account.
 * ──────────────────────────────────────────────────────────────────────────── */

const staffRow = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(STAFF_ROLES),
  active: z.boolean(),
  mfaEnabled: z.boolean(),
  createdAt: z.iso.datetime(),
})

const idParams = z.object({ id: z.string().uuid() })

/** Serialises every staff change so two Super admins demoting each other cannot leave nobody. */
const lockStaffChanges = (tx: Pick<typeof db, 'execute'>) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin_role_change'))`)

const toRow = (u: typeof users.$inferSelect) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role as StaffRole,
  active: u.staffDeactivatedAt === null,
  mfaEnabled: u.mfaEnabledAt !== null,
  createdAt: u.createdAt.toISOString(),
})

export const adminStaffRoutes: FastifyPluginAsyncZod = async (app) => {
  const notSelf = (actorId: string | undefined, targetId: string, what: string) => {
    if (actorId === targetId) throw ApiError.conflict('own_account', `You cannot ${what} your own account. Ask another Super admin.`)
  }

  const audit = (tx: Pick<typeof db, 'insert'>, actorId: string, action: string, targetId: string) =>
    tx.insert(adminAuditEvents).values({ actorId, action, resource: `user:${targetId}`, statusCode: 200 })

  app.get(
    '/admin/staff',
    {
      config: { permission: 'staff.manage' },
      schema: {
        tags: ['Admin'],
        summary: 'Staff accounts',
        description: 'Super admins and managers, active and deactivated.',
        response: { 200: z.object({ staff: z.array(staffRow) }) },
      },
    },
    async () => {
      const rows = await db.select().from(users).where(inArray(users.role, [...STAFF_ROLES])).orderBy(asc(users.role), asc(users.name))
      return { staff: rows.map(toRow) }
    },
  )

  app.post(
    '/admin/staff',
    {
      config: { permission: 'staff.manage' },
      schema: {
        tags: ['Admin'],
        summary: 'Add a member of staff',
        description:
          'Gives an existing account a staff role. If no account uses the email, one is created and the person is emailed a link to set a password (valid for one hour; after that they can use "Forgot your password?").',
        body: z.object({ email: emailSchema, name: z.string().trim().min(1).max(120).optional(), role: z.enum(STAFF_ROLES) }),
        response: { 200: z.object({ member: staffRow, created: z.boolean(), invited: z.boolean() }), 409: problemSchema },
      },
    },
    async (request) => {
      const { email, role } = request.body
      if (isPlaceholderEmail(email)) throw ApiError.badRequest('Use the person’s own email address.')
      const actorId = request.session!.userId
      const result = await db.transaction(async (tx) => {
        await lockStaffChanges(tx)
        const [existing] = await tx.select().from(users).where(eq(users.email, email)).for('update')
        if (existing) {
          if (isStaffRole(existing.role) && existing.staffDeactivatedAt === null) {
            throw ApiError.conflict('already_staff', `This account is already a ${STAFF_ROLE_LABEL[existing.role]}.`)
          }
          const [updated] = await tx
            .update(users)
            .set({ role, staffDeactivatedAt: null, updatedAt: new Date() })
            .where(eq(users.id, existing.id))
            .returning()
          await audit(tx, actorId, `staff.added ${role}`, existing.id)
          return { user: updated, created: false }
        }
        const [created] = await tx
          .insert(users)
          .values({
            email,
            name: request.body.name ?? email.split('@')[0],
            // Nobody knows this password; the emailed link sets the first one.
            passwordHash: await hash(randomBytes(32).toString('base64url'), ARGON2),
            role,
          })
          .returning()
        await audit(tx, actorId, `staff.added ${role}`, created.id)
        return { user: created, created: true }
      })
      // A promotion signs them out so their next sign-in picks the role up everywhere.
      if (!result.created) await destroyAllSessionsFor(result.user.id)
      let invited = false
      if (result.created) {
        const token = await issueToken(result.user.id, 'password_reset')
        const sent = await sendEmail({
          to: result.user.email,
          subject: 'You have been added to the Elegant Sip staff page',
          heading: 'Set your password',
          body: [
            `You have been added as a ${STAFF_ROLE_LABEL[role]} on the Elegant Sip staff page.`,
            'Choose a password with the link below. It works once and expires in an hour. After that, use "Forgot your password?" on the sign-in form.',
          ],
          action: { label: 'Set my password', url: `${env.SITE_URL}/reset-password?token=${token}` },
        })
        invited = sent.delivered
      }
      return { member: toRow(result.user), created: result.created, invited }
    },
  )

  app.patch(
    '/admin/staff/:id',
    {
      config: { permission: 'staff.manage' },
      schema: {
        tags: ['Admin'],
        summary: 'Change a staff member’s role',
        description: 'Between Super admin and Manager. Not your own, and never the last active Super admin. Signs them out everywhere.',
        params: idParams,
        body: z.object({ role: z.enum(STAFF_ROLES) }),
        response: { 200: z.object({ member: staffRow }), 404: problemSchema, 409: problemSchema },
      },
    },
    async (request) => {
      const actorId = request.session!.userId
      notSelf(actorId, request.params.id, 'change the role of')
      const { role } = request.body
      const member = await db.transaction(async (tx) => {
        await lockStaffChanges(tx)
        const [user] = await tx.select().from(users).where(eq(users.id, request.params.id)).for('update')
        if (!user || !isStaffRole(user.role)) throw ApiError.notFound('That member of staff')
        if (user.role === role) return user
        if (user.role === 'admin' && user.staffDeactivatedAt === null && (await activeSuperAdmins(tx)) <= 1) {
          throw ApiError.conflict('last_super_admin', 'This is the last active Super admin. Make someone else a Super admin first.')
        }
        const [updated] = await tx.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, user.id)).returning()
        await audit(tx, actorId, `staff.role_changed ${user.role}→${role}`, user.id)
        return updated
      })
      await destroyAllSessionsFor(member.id)
      return { member: toRow(member) }
    },
  )

  for (const action of ['deactivate', 'reactivate'] as const) {
    app.post(
      `/admin/staff/:id/${action}`,
      {
        config: { permission: 'staff.manage' },
        schema: {
          tags: ['Admin'],
          summary: action === 'deactivate' ? 'Remove a staff member’s access' : 'Restore a staff member’s access',
          description:
            action === 'deactivate'
              ? 'They are signed out everywhere and their account becomes a customer account. Their role is kept for reactivation. Not your own, and never the last active Super admin.'
              : 'Restores the role they had. They are signed out so their next sign-in picks it up.',
          params: idParams,
          response: { 200: z.object({ member: staffRow }), 404: problemSchema, 409: problemSchema },
        },
      },
      async (request) => {
        const actorId = request.session!.userId
        notSelf(actorId, request.params.id, action)
        const member = await db.transaction(async (tx) => {
          await lockStaffChanges(tx)
          const [user] = await tx.select().from(users).where(eq(users.id, request.params.id)).for('update')
          if (!user || !isStaffRole(user.role)) throw ApiError.notFound('That member of staff')
          const active = user.staffDeactivatedAt === null
          if ((action === 'deactivate') !== active) return user
          if (action === 'deactivate' && user.role === 'admin' && (await activeSuperAdmins(tx)) <= 1) {
            throw ApiError.conflict('last_super_admin', 'This is the last active Super admin. Make someone else a Super admin first.')
          }
          const [updated] = await tx
            .update(users)
            .set({ staffDeactivatedAt: action === 'deactivate' ? new Date() : null, updatedAt: new Date() })
            .where(eq(users.id, user.id))
            .returning()
          await audit(tx, actorId, `staff.${action}d ${user.role}`, user.id)
          return updated
        })
        await destroyAllSessionsFor(member.id)
        return { member: toRow(member) }
      },
    )
  }
}
