import { and, count, eq, isNull } from 'drizzle-orm'
import { isStaffRole, type StaffRole, type UserRole } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { users } from '../db/schema-commerce.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Who counts as staff right now.
 *
 * A deactivated member of staff keeps their role in the database (so it can be
 * restored) but is treated everywhere as a customer. Always read through
 * effectiveRole, never users.role directly, when deciding access.
 * ──────────────────────────────────────────────────────────────────────────── */

export function effectiveRole(user: { role: UserRole; staffDeactivatedAt: Date | null }): UserRole {
  return isStaffRole(user.role) && user.staffDeactivatedAt ? 'customer' : user.role
}

/** The caller's staff role, read from the database on every call; null when not active staff. */
export async function activeStaffRole(userId: string): Promise<StaffRole | null> {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { role: true, staffDeactivatedAt: true },
  })
  if (!user) return null
  const role = effectiveRole(user)
  return isStaffRole(role) ? role : null
}

/** Active Super admins, counted inside the caller's transaction. */
export async function activeSuperAdmins(tx: Pick<typeof db, 'select'>): Promise<number> {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.role, 'admin'), isNull(users.staffDeactivatedAt)))
  return n
}
