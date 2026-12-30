import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AdminShipment } from '../../lib/api'

const api = vi.hoisted(() => ({
  admin: { shipment: vi.fn(), courierRates: vi.fn(), bookShipment: vi.fn(), cancelShipment: vi.fn(), syncShipment: vi.fn() },
}))
vi.mock('../../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/api')>()), api }))

import ShipmentPanel from './ShipmentPanel'

const shipment = (overrides: Partial<AdminShipment> = {}): AdminShipment => ({
  provider: 'shiprocket',
  status: 'pickup_scheduled',
  providerStatus: 'PICKUP SCHEDULED',
  awb: 'AWB111',
  courierName: 'Amazon Shipping',
  trackingUrl: null,
  labelUrl: 'https://label.example/1.pdf',
  weightGrams: 300,
  pickupScheduledAt: '2026-12-30T05:00:00.000Z',
  expectedDeliveryAt: null,
  deliveredAt: null,
  lastError: null,
  lastSyncedAt: null,
  events: [],
  ...overrides,
})

const rates = {
  weightGrams: 300,
  recommendedCourierId: 7,
  couriers: [
    { courierId: 7, courierName: 'Amazon Shipping', rate: 4000, estimatedDays: 4, etd: null, rating: 4 },
    { courierId: 9, courierName: 'Delhivery', rate: 4500, estimatedDays: 3, etd: null, rating: 4.2 },
  ],
}

const open = (s: AdminShipment) => {
  api.admin.shipment.mockResolvedValue({ provider: 'shiprocket', shipment: s, phone: '9830012345' })
  const onChanged = vi.fn()
  render(<ShipmentPanel orderNumber="ES-1" orderStatus="packed" onChanged={onChanged} />)
  return onChanged
}

beforeEach(() => {
  for (const fn of Object.values(api.admin)) fn.mockReset()
})

describe('ShipmentPanel, changing courier', () => {
  it('says when the courier failed to pick up, then moves the parcel to another courier', async () => {
    const onChanged = open(shipment({ status: 'pickup_failed', providerStatus: 'PICKUP EXCEPTION' }))
    expect(await screen.findByText(/Amazon Shipping did not pick up this parcel/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Change courier' }))
    // Nothing is cancelled until staff confirm.
    expect(api.admin.cancelShipment).not.toHaveBeenCalled()
    api.admin.cancelShipment.mockResolvedValue({ shipment: shipment({ status: 'cancelled' }) })
    api.admin.courierRates.mockResolvedValue(rates)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel it and choose another' }))

    // The failed courier is marked, and another one is preselected even though it was recommended.
    expect(await screen.findByText('Failed to pick up')).toBeTruthy()
    expect(screen.getByText(/booking \(AWB AWB111\) is cancelled/)).toBeTruthy()
    expect((screen.getByRole('radio', { name: /Delhivery/ }) as HTMLInputElement).checked).toBe(true)

    api.admin.bookShipment.mockResolvedValue({ shipment: shipment({ awb: 'AWB222', courierName: 'Delhivery' }) })
    fireEvent.click(screen.getByRole('button', { name: 'Book selected courier' }))
    await waitFor(() => expect(api.admin.bookShipment).toHaveBeenCalledWith('ES-1', { courierId: 9, phone: '9830012345' }))
    expect(await screen.findByText('AWB222')).toBeTruthy()
    expect(onChanged).toHaveBeenCalled()
  })

  it('keeps the booking when staff change their mind', async () => {
    open(shipment())
    fireEvent.click(await screen.findByRole('button', { name: 'Change courier' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep this courier' }))
    expect(api.admin.cancelShipment).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Change courier' })).toBeTruthy()
  })

  it('offers no change once the courier has the parcel', async () => {
    open(shipment({ status: 'in_transit', providerStatus: 'IN TRANSIT' }))
    await screen.findByText('AWB111')
    expect(screen.queryByRole('button', { name: 'Change courier' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Cancel shipment/ })).toBeNull()
  })
})
