import { describe, expect, it } from 'vitest'
import { PERMISSIONS, can, isStaffRole, rolesWith } from './permissions.js'

describe('permissions', () => {
  it('gives the Super admin every permission', () => {
    for (const p of PERMISSIONS) expect(can('admin', p)).toBe(true)
  })

  it('denies customers, unknown roles and missing roles everything', () => {
    for (const p of PERMISSIONS) {
      expect(can('customer', p)).toBe(false)
      expect(can('owner', p)).toBe(false)
      expect(can(undefined, p)).toBe(false)
      expect(can(null, p)).toBe(false)
    }
  })

  it('keeps managers out of money, exports, settings, audit and staff', () => {
    for (const p of ['refunds.issue', 'data.export', 'reports.view', 'settings.manage', 'audit.view', 'staff.manage', 'products.edit', 'offers.manage', 'outbox.manage', 'insights.customerContact'] as const) {
      expect(can('manager', p)).toBe(false)
    }
  })

  it('lets managers run day-to-day work', () => {
    for (const p of ['insights.view', 'orders.view', 'orders.update', 'shipments.manage', 'returns.manage', 'inventory.update', 'messages.view', 'products.view'] as const) {
      expect(can('manager', p)).toBe(true)
    }
  })

  it('names who holds a permission', () => {
    expect(rolesWith('staff.manage')).toEqual(['admin'])
    expect(rolesWith('orders.view')).toEqual(['admin', 'manager'])
    expect(isStaffRole('customer')).toBe(false)
  })
})
