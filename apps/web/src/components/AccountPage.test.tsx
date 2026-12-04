import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import type { User } from './AuthContext'

const api = vi.hoisted(() => ({
  orders: { list: vi.fn(), requestClaim: vi.fn(), verifyClaim: vi.fn() },
  account: { requestWhatsApp: vi.fn(), verifyWhatsApp: vi.fn() },
}))
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api }))
const user: User = {
  id: '7e3c6a0e-0000-4000-8000-000000000002',
  name: 'Tea Lover',
  email: 'whatsapp-9876543210@whatsapp.elegantsip.invalid',
  role: 'customer',
  emailVerified: false,
  emailIsPlaceholder: true,
  nameIsPlaceholder: true,
  phone: '+919876543210',
}
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user, logout: vi.fn(), refresh: vi.fn() }) }))
vi.mock('./UiContext', () => ({ useUi: () => ({ openLogin: vi.fn() }) }))
vi.mock('./CartContext', () => ({ useCart: () => ({ wishlist: [], addToCart: vi.fn() }) }))
vi.mock('./account/AddressBookSection', () => ({ default: () => null }))
vi.mock('./account/AccountSettingsSection', () => ({ default: () => null }))
vi.mock('../lib/router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
  navigate: vi.fn(),
  useDocumentMeta: vi.fn(),
}))

import AccountPage from './AccountPage'
import { ApiClientError } from '../lib/api'

const CHALLENGE = '0b6b5a2e-0000-4000-8000-000000000003'
const order = { number: 'ES-20261202-A1B2C3', status: 'paid', placedAt: '2026-12-02T10:00:00.000Z', items: [], total: 157700, shipment: null }

beforeEach(() => {
  vi.clearAllMocks()
  api.orders.list.mockResolvedValue({ orders: [] })
})

describe('adding a guest order to the account', () => {
  it('sends a code for the order number, then adds the order with it', async () => {
    api.orders.requestClaim.mockResolvedValue({ challengeId: CHALLENGE, delivered: true, alreadyYours: false })
    api.orders.verifyClaim.mockResolvedValue({ orderNumber: order.number })
    const ui = userEvent.setup()
    render(<AccountPage />)

    await ui.type(await screen.findByLabelText('Order number'), ' es-20261202-a1b2c3 ')
    await ui.click(screen.getByRole('button', { name: 'Send code' }))
    expect(api.orders.requestClaim).toHaveBeenCalledWith(order.number)
    expect(await screen.findByText(/we sent a 6-digit code to the email address used for it/)).toBeTruthy()

    api.orders.list.mockResolvedValue({ orders: [order] })
    await ui.type(screen.getByLabelText('6-digit code'), '123456')
    await ui.click(screen.getByRole('button', { name: 'Add order' }))
    expect(api.orders.verifyClaim).toHaveBeenCalledWith(CHALLENGE, '123456')
    expect(await screen.findByText(`${order.number} has been added to your orders.`)).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText(order.number).length).toBeGreaterThan(0))
  })

  it('arrives from an order link with the number filled in and the field focused, and links back to the order', async () => {
    window.history.replaceState(null, '', `/account?add=${order.number}`)
    try {
      api.orders.requestClaim.mockResolvedValue({ challengeId: CHALLENGE, delivered: true, alreadyYours: false })
      api.orders.verifyClaim.mockResolvedValue({ orderNumber: order.number })
      const ui = userEvent.setup()
      render(<AccountPage />)
      const input = await screen.findByLabelText('Order number')
      expect((input as HTMLInputElement).value).toBe(order.number)
      await waitFor(() => expect(document.activeElement).toBe(input))

      await ui.click(screen.getByRole('button', { name: 'Send code' }))
      await ui.type(await screen.findByLabelText('6-digit code'), '123456')
      await ui.click(screen.getByRole('button', { name: 'Add order' }))
      const link = await screen.findByRole('link', { name: 'View order' })
      expect(link.getAttribute('href')).toBe(`/order/${order.number}`)
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('says so when the order is already in the account, without asking for a code', async () => {
    api.orders.requestClaim.mockResolvedValue({ challengeId: CHALLENGE, delivered: false, alreadyYours: true })
    const ui = userEvent.setup()
    render(<AccountPage />)
    await ui.type(await screen.findByLabelText('Order number'), order.number)
    await ui.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByText(`${order.number} is already in your orders.`)).toBeTruthy()
    expect(screen.queryByLabelText('6-digit code')).toBeNull()
  })

  it('shows the API message for a wrong code and keeps the code field', async () => {
    api.orders.requestClaim.mockResolvedValue({ challengeId: CHALLENGE, delivered: true, alreadyYours: false })
    api.orders.verifyClaim.mockRejectedValue(new ApiClientError(400, 'bad_request', 'That code is invalid or has expired. Request a new one.'))
    const ui = userEvent.setup()
    render(<AccountPage />)
    await ui.type(await screen.findByLabelText('Order number'), order.number)
    await ui.click(screen.getByRole('button', { name: 'Send code' }))
    await ui.type(await screen.findByLabelText('6-digit code'), '000000')
    await ui.click(screen.getByRole('button', { name: 'Add order' }))
    expect(await screen.findByText('That code is invalid or has expired. Request a new one.')).toBeTruthy()
    expect(screen.getByLabelText('6-digit code')).toBeTruthy()
  })
})
