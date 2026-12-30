import { useCallback } from 'react'
import { STAFF_ROLE_LABEL, can, isStaffRole, rolesWith, type Permission } from '@elegantsip/shared/permissions'
import { useAuth } from '../AuthContext'

/*
 * What the signed-in member of staff may do, from the same permission map the
 * API enforces (packages/shared/src/permissions.ts). Hiding a control here is
 * a courtesy; the API refuses the request either way.
 */
export function useCan(): (permission: Permission) => boolean {
  const { user } = useAuth()
  const role = user?.role
  return useCallback((permission: Permission) => can(role, permission), [role])
}

/** "Super admin", "Manager", or null for a customer. */
export const staffRoleLabel = (role: string | undefined | null) => (isStaffRole(role) ? STAFF_ROLE_LABEL[role] : null)

/** "a Super admin" style wording for who holds a permission. */
export const whoCan = (permission: Permission) => rolesWith(permission).map((r) => STAFF_ROLE_LABEL[r]).join(' or ')
