/* ────────────────────────────────────────────────────────────────────────────
 * Staff roles and what each may do.
 *
 * The one permission map. The API checks it on every admin request and the
 * admin page reads it to decide what to show, so the two cannot disagree.
 * Anything not listed for a role is denied.
 *
 * `admin` is the database name of the Super admin role (kept so existing
 * accounts and sessions carry on unchanged); `manager` runs the shop day to day.
 * ──────────────────────────────────────────────────────────────────────────── */

export const USER_ROLES = ['customer', 'admin', 'manager'] as const
export type UserRole = (typeof USER_ROLES)[number]

export const STAFF_ROLES = ['admin', 'manager'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export const STAFF_ROLE_LABEL: Record<StaffRole, string> = {
  admin: 'Super admin',
  manager: 'Manager',
}

export const PERMISSIONS = [
  'insights.view',
  'insights.customerContact',
  'reports.view',
  'data.export',
  'orders.view',
  'orders.update',
  'shipments.manage',
  'returns.manage',
  'refunds.view',
  'refunds.issue',
  'inventory.view',
  'inventory.update',
  'messages.view',
  'carts.view',
  'customers.view',
  'products.view',
  'products.edit',
  'offers.manage',
  'reviews.moderate',
  'outbox.manage',
  'system.status',
  'settings.manage',
  'audit.view',
  'staff.manage',
] as const
export type Permission = (typeof PERMISSIONS)[number]

const MANAGER: readonly Permission[] = [
  'insights.view',
  'orders.view',
  'orders.update',
  'shipments.manage',
  'returns.manage',
  'refunds.view',
  'inventory.view',
  'inventory.update',
  'messages.view',
  'carts.view',
  'customers.view',
  'products.view',
  'reviews.moderate',
  'system.status',
]

export const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  admin: PERMISSIONS,
  manager: MANAGER,
}

export const isStaffRole = (role: string | null | undefined): role is StaffRole =>
  role === 'admin' || role === 'manager'

/** True only for a staff role that lists the permission. Customers and unknown roles get nothing. */
export function can(role: string | null | undefined, permission: Permission): boolean {
  return isStaffRole(role) && ROLE_PERMISSIONS[role].includes(permission)
}

/** The staff roles that hold a permission, for "ask a Super admin" style messages. */
export const rolesWith = (permission: Permission): StaffRole[] => STAFF_ROLES.filter((role) => can(role, permission))
