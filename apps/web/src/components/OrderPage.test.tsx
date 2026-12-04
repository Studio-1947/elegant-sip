import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InvoiceView, OrderView } from '../lib/api'

const api = vi.hoisted(() => ({ orders: { get: vi.fn(), invoice: vi.fn() } }))
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api }))
const auth = vi.hoisted(() => ({ state: { user: null as null | { id: string }, loading: false } }))
vi.mock('./AuthContext', () => ({ useAuth: () => auth.state }))
const ui = vi.hoisted(() => ({ openLogin: vi.fn() }))
vi.mock('./UiContext', () => ({ useUi: () => ui }))
const analytics = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('../lib/analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/analytics')>()), track: analytics.track }))

import OrderPage from './OrderPage'
import { ApiClientError } from '../lib/api'
import { rememberPendingPurchase } from '../lib/pendingPurchase'

const NUMBER = 'ES-20261110-ABCD'

const order: OrderView = {
  number: NUMBER,
  status: 'paid',
  placedAt: '2026-11-10T05:00:00.000Z',
  paidAt: '2026-11-10T05:01:00.000Z',
  shippedAt: null,
  cancelledAt: null,
  email: 'asha@example.com',
  items: [],
  subtotal: 86_100,
  discount: 0,
  couponCode: null,
  shippingMethod: 'standard',
  shippingFee: 0,
  tax: 4_100,
  total: 86_100,
  shipping: { name: 'Asha Rai', line1: '12 Mall Road', city: 'Darjeeling', postalCode: '734101', state: 'West Bengal', country: 'India' },
  billing: { name: 'Asha Rai', line1: '12 Mall Road', city: 'Darjeeling', postalCode: '734101', state: 'West Bengal', country: 'India' },
  tracking: null,
  shipment: null,
}

const notFound = () => new ApiClientError(404, 'not_found', 'That order could not be found.')

beforeEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  auth.state = { user: null, loading: false }
})

describe('order page from an email link', () => {
  it('asks a signed-out customer to sign in instead of saying "not found"', async () => {
    api.orders.get.mockRejectedValue(notFound())
    const user = userEvent.setup()
    render(<OrderPage id={NUMBER} />)
    expect(await screen.findByRole('heading', { name: 'Sign in to view this order' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(ui.openLogin).toHaveBeenCalled()
  })

  it('loads the order as soon as the customer signs in, without a reload', async () => {
    api.orders.get.mockRejectedValueOnce(notFound()).mockResolvedValue(order)
    const { rerender } = render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: 'Sign in to view this order' })

    auth.state = { user: { id: 'user-1' }, loading: false }
    rerender(<OrderPage id={NUMBER} />)
    expect(await screen.findByRole('heading', { name: NUMBER })).toBeTruthy()
    expect(api.orders.get).toHaveBeenCalledTimes(2)
  })

  it('waits for the sign-in check before asking for the order', async () => {
    auth.state = { user: null, loading: true }
    render(<OrderPage id={NUMBER} />)
    expect(screen.getByText('Loading your order…')).toBeTruthy()
    expect(api.orders.get).not.toHaveBeenCalled()
  })

  /* The API answers alike for another account's order and for a guest order not
     yet in this one, so both get the way to add it. Only the emailed code to the
     order's own address can actually move it. */
  it('offers a signed-in customer the way to add an order that is not in their account', async () => {
    auth.state = { user: { id: 'user-2' }, loading: false }
    api.orders.get.mockRejectedValue(notFound())
    render(<OrderPage id={NUMBER} />)
    expect(await screen.findByRole('heading', { name: 'This order is not in your account' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Add it to my account' }).getAttribute('href')).toBe(`/account?add=${NUMBER}`)
  })

  it('still says "not found" when the order could not be loaded for another reason', async () => {
    auth.state = { user: { id: 'user-2' }, loading: false }
    api.orders.get.mockRejectedValue(new ApiClientError(500, 'server_error', 'Something went wrong.'))
    render(<OrderPage id={NUMBER} />)
    expect(await screen.findByRole('heading', { name: 'Order not found' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Add it to my account' })).toBeNull()
  })
})

describe('order timeline', () => {
  const shipment = (status: string, events: { at: string; status: string; location: string | null; detail: string | null }[] = []) =>
    ({ status, courierName: 'Delhivery', awb: 'AWB123', trackingUrl: null, expectedDeliveryAt: null, deliveredAt: null, events }) as unknown as OrderView['shipment']
  const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent ?? '')

  beforeEach(() => {
    auth.state = { user: { id: 'user-1' }, loading: false }
  })

  it('has no "Out for delivery" step for an order without courier tracking', async () => {
    api.orders.get.mockResolvedValue(order)
    render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: NUMBER })
    expect(steps().some((s) => s.includes('Out for delivery'))).toBe(false)
  })

  it('shows "Out for delivery" as the next step while the parcel is in transit', async () => {
    api.orders.get.mockResolvedValue({ ...order, status: 'shipped', shippedAt: '2026-11-11T05:00:00.000Z', shipment: shipment('in_transit') })
    render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: NUMBER })
    const labels = steps()
    const outIndex = labels.findIndex((s) => s.includes('Out for delivery'))
    expect(outIndex).toBeGreaterThan(labels.findIndex((s) => s.startsWith('Shipped')))
    expect(outIndex).toBeLessThan(labels.findIndex((s) => s.startsWith('Delivered')))
    expect(labels[outIndex]).toContain('The courier will take it out on the delivery day.')
  })

  it('marks "Out for delivery" done, dated from the courier scan', async () => {
    const scan = { at: '2026-11-12T03:30:00.000Z', status: 'OUT FOR DELIVERY', location: 'Siliguri', detail: null }
    api.orders.get.mockResolvedValue({ ...order, status: 'shipped', shippedAt: '2026-11-11T05:00:00.000Z', shipment: shipment('out_for_delivery', [scan]) })
    render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: NUMBER })
    const step = steps().find((s) => s.startsWith('Out for delivery'))
    expect(step).toBeTruthy()
    expect(step).not.toContain('The courier will take it out')
    expect(step).not.toContain('Taken out for delivery.')
  })
})

describe('purchases the bank confirms later', () => {
  it('records the purchase once, when the order first shows as paid', async () => {
    auth.state = { user: { id: 'user-1' }, loading: false }
    rememberPendingPurchase(NUMBER)
    api.orders.get.mockResolvedValue({ ...order, items: [{ productSlug: 'first-flush', productName: 'First Flush', variantSize: '100 g', quantity: 2, unitPrice: 43_050, lineTotal: 86_100, imageSrc: '/x.webp' }] })
    const { unmount } = render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: NUMBER })
    expect(analytics.track).toHaveBeenCalledWith('purchase', expect.objectContaining({ order: NUMBER, value: 86_100, units: 2 }))
    unmount()

    // Opening the order again does not count it twice.
    analytics.track.mockClear()
    render(<OrderPage id={NUMBER} />)
    await screen.findByRole('heading', { name: NUMBER })
    expect(analytics.track).not.toHaveBeenCalledWith('purchase', expect.anything())
  })
})

describe('invoice button', () => {
  const invoice: InvoiceView = {
    number: 'ES/2026-27/0001',
    issuedAt: '2026-11-10T06:00:00.000Z',
    isTaxInvoice: true,
    sellerGstin: '19ABCDE1234F1Z5',
    placeOfSupply: 'West Bengal',
    hsn: '0902',
    taxRatePercent: 5,
    lines: [],
    totals: { subtotal: '₹861.00', discount: '₹0.00', shipping: 'Free', cgst: '₹20.50', sgst: '₹20.50', igst: null, total: '₹861.00' },
    buyer: { name: 'Asha Rai', line1: '12 Mall Road', city: 'Darjeeling', postalCode: '734101', state: 'West Bengal' },
  }

  const fakePopup = () => {
    const written: string[] = []
    const popup = {
      opener: {} as unknown,
      close: vi.fn(),
      document: { open: vi.fn(() => written.splice(0)), write: vi.fn((html: string) => written.push(html)), close: vi.fn() },
    }
    return { popup, written }
  }

  it('opens the window during the click, then fills it with the invoice', async () => {
    auth.state = { user: { id: 'user-1' }, loading: false }
    api.orders.get.mockResolvedValue(order)
    let deliver: (value: { invoice: InvoiceView }) => void = () => {}
    api.orders.invoice.mockReturnValue(new Promise((resolve) => (deliver = resolve)))
    const { popup, written } = fakePopup()
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
    const user = userEvent.setup()

    render(<OrderPage id={NUMBER} />)
    await user.click(await screen.findByRole('button', { name: 'Invoice / Print PDF' }))
    // Opened before the invoice arrived, so pop-up blockers allow it.
    expect(open).toHaveBeenCalledTimes(1)
    expect(written.join('')).toContain('Loading')

    deliver({ invoice })
    await waitFor(() => expect(written.join('')).toContain('ES/2026-27/0001'))
    expect(popup.close).not.toHaveBeenCalled()
  })

  it('tells the customer when the browser blocks the window', async () => {
    auth.state = { user: { id: 'user-1' }, loading: false }
    api.orders.get.mockResolvedValue(order)
    vi.spyOn(window, 'open').mockReturnValue(null)
    const user = userEvent.setup()

    render(<OrderPage id={NUMBER} />)
    await user.click(await screen.findByRole('button', { name: 'Invoice / Print PDF' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Allow pop-ups')
    expect(api.orders.invoice).not.toHaveBeenCalled()
  })

  it('closes the window and explains when the invoice is not ready', async () => {
    auth.state = { user: { id: 'user-1' }, loading: false }
    api.orders.get.mockResolvedValue(order)
    api.orders.invoice.mockRejectedValue(new ApiClientError(404, 'not_found', 'An invoice for this order was not found.'))
    const { popup } = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
    const user = userEvent.setup()

    render(<OrderPage id={NUMBER} />)
    await user.click(await screen.findByRole('button', { name: 'Invoice / Print PDF' }))
    expect((await screen.findByRole('alert')).textContent).toContain('An invoice for this order was not found.')
    expect(popup.close).toHaveBeenCalled()
  })
})
