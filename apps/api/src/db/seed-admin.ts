import { hash, verify } from '@node-rs/argon2'
import { eq } from 'drizzle-orm'
import { env } from '../env.js'
import { destroyAllSessionsFor } from '../lib/sessions.js'
import { ARGON2, emailSchema, passwordSchema } from '../routes/auth-shared.js'
import { db } from './client.js'
import { adminAuditEvents, users } from './schema-commerce.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Staff account from ADMIN_EMAIL / ADMIN_PASSWORD, applied on every boot.
 *
 * While both are set, .env is the source of truth for this one account:
 *  · missing  → created as a verified admin
 *  · present  → made admin if it was a customer, and its password reset to
 *               ADMIN_PASSWORD if it differs (ending its existing sessions)
 *  · a Manager, or deactivated → left alone. Both only happen through
 *               Settings → Staff, and a restart must not undo a Super admin's
 *               decision. The log says how to resolve it.
 * Every promotion and password reset writes an admin_audit_events row, so the
 * Activity log shows changes that did not come from the site.
 * Blank them once the account exists to manage it from the site only.
 * Removing them never demotes anyone.
 *
 * Bad values are logged and skipped, never fatal: a shop that will not start
 * over an admin typo is worse than one missing an admin until it is fixed.
 * ──────────────────────────────────────────────────────────────────────────── */

type Log = { info: (msg: string) => void; error: (msg: string) => void }

export type AdminSeedResult = 'skipped' | 'invalid' | 'created' | 'updated' | 'unchanged' | 'kept'

export async function seedAdmin(
  config: Pick<typeof env, 'ADMIN_EMAIL' | 'ADMIN_PASSWORD' | 'ADMIN_NAME'> = env,
  log: Log = console,
): Promise<AdminSeedResult> {
  if (!config.ADMIN_EMAIL && !config.ADMIN_PASSWORD) return 'skipped'

  const email = emailSchema.safeParse(config.ADMIN_EMAIL ?? '')
  const password = passwordSchema.safeParse(config.ADMIN_PASSWORD ?? '')
  if (!email.success || !password.success) {
    const problems = [
      !email.success && 'ADMIN_EMAIL must be a valid email address',
      !password.success && 'ADMIN_PASSWORD must be at least 10 characters',
    ].filter(Boolean)
    log.error(`admin account not seeded: ${problems.join('; ')}`)
    return 'invalid'
  }

  const name = config.ADMIN_NAME?.trim() || 'Shop admin'
  const existing = await db.query.users.findFirst({ where: eq(users.email, email.data) })

  if (!existing) {
    const passwordHash = await hash(password.data, ARGON2)
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ email: email.data, name, passwordHash, role: 'admin', emailVerifiedAt: new Date() })
        .returning({ id: users.id })
      await tx.insert(adminAuditEvents).values({ actorId: created!.id, action: 'staff.seeded_from_env created', resource: `user:${created!.id}`, statusCode: 200 })
    })
    log.info(`admin account created for ${email.data}`)
    return 'created'
  }

  if (existing.role === 'manager' || existing.staffDeactivatedAt) {
    const state = existing.staffDeactivatedAt ? 'deactivated' : 'a Manager'
    log.error(
      `admin account ${email.data} is ${state}, so ADMIN_EMAIL was not applied. Change it in Settings → Staff, or blank ADMIN_EMAIL and ADMIN_PASSWORD.`,
    )
    return 'kept'
  }

  let passwordMatches: boolean
  try {
    passwordMatches = await verify(existing.passwordHash, password.data)
  } catch {
    passwordMatches = false
  }
  if (existing.role === 'admin' && passwordMatches) return 'unchanged'

  const passwordHash = passwordMatches ? null : await hash(password.data, ARGON2)
  const audit = [
    existing.role !== 'admin' && `staff.seeded_from_env ${existing.role}→admin`,
    !passwordMatches && 'staff.seeded_from_env password_reset',
  ].filter((action): action is string => Boolean(action))
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        role: 'admin',
        emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        ...(passwordHash ? { passwordHash } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing.id))
    await tx.insert(adminAuditEvents).values(audit.map((action) => ({ actorId: existing.id, action, resource: `user:${existing.id}`, statusCode: 200 })))
  })
  // Same rule as a password change on the site: old sessions do not survive it.
  if (!passwordMatches) await destroyAllSessionsFor(existing.id)

  const changes = [existing.role !== 'admin' && 'promoted to admin', !passwordMatches && 'password reset from ADMIN_PASSWORD']
  log.info(`admin account ${email.data}: ${changes.filter(Boolean).join(', ')}`)
  return 'updated'
}
