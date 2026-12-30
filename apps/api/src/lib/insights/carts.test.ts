import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
import { db, sql } from '../../db/client.js'
import { products } from '../../db/schema.js'
import { carts, orders, users, type CartLineSnapshot } from '../../db/schema-commerce.js'
import { cartInsights } from './carts.js'
import { periods } from './metrics.js'
import { funnel } from './overview.js'

/*
 * Cart insights SQL, run against carts dated 2001 with "now" set to 15 April
 * 2001, so nothing else in the dev database falls in the window.
 */

const TAG = `cartins${Date.now()}`
const NOW = new Date('2001-04-15T12:00:00+05:30')
const ids: string[] = []
const orderIds: string[] = []
let available = true
let flush = ''
let green = ''

const line = (slug: string, quantity: number, unitPrice: number): CartLineSnapshot => ({ productSlug: slug, productName: slug, variantSize: '100 g', quantity, unitPrice })

async function cart(createdAt: string, opts: { items: CartLineSnapshot[]; checkout?: boolean; orderId?: string; userId?: string }) {
  const id = randomUUID()
  ids.push(id)
  const at = new Date(createdAt)
  await db.insert(carts).values({
    id,
    userId: opts.userId ?? null,
    items: opts.items,
    itemCount: opts.items.reduce((a, l) => a + l.quantity, 0),
    subtotal: opts.items.reduce((a, l) => a + l.quantity * l.unitPrice, 0),
    checkoutStartedAt: opts.checkout ? at : null,
    orderId: opts.orderId ?? null,
    createdAt: at,
    updatedAt: at,
  })
}

async function order(n: number, paid: boolean) {
  const at = new Date('2001-03-15T12:00:00+05:30')
  const [row] = await db
    .insert(orders)
    .values({
      number: `T-${TAG}-${n}`,
      email: `${TAG}.${n}@example.test`,
      status: paid ? 'paid' : 'cancelled',
      shippingName: 'Test Buyer',
      shippingLine1: '1 Tea Lane',
      shippingCity: 'Darjeeling',
      shippingPostalCode: '734101',
      shippingState: 'West Bengal',
      subtotal: 1000,
      shippingMethod: 'standard',
      shippingFee: 0,
      tax: 0,
      total: 1000,
      placedAt: at,
      paidAt: paid ? at : null,
      cancelledAt: paid ? null : at,
    })
    .returning({ id: orders.id })
  orderIds.push(row.id)
  return row.id
}

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  const pick = async (category: string) => (await db.query.products.findFirst({ where: eq(products.category, category), columns: { slug: true } }))!.slug
  flush = await pick('First Flush')
  green = await pick('Green Tea')
  const [shopper] = await db.insert(users).values({ email: `${TAG}.shopper@example.test`, name: 'Cart Shopper', passwordHash: 'x' }).returning({ id: users.id })

  await cart('2001-03-02T10:00:00+05:30', { items: [line(flush, 1, 10000), line(green, 2, 6000)] }) // left before checkout
  await cart('2001-03-10T10:00:00+05:30', { items: [line(flush, 1, 10000)], checkout: true, userId: shopper.id }) // left at checkout, signed in
  await cart('2001-03-12T10:00:00+05:30', { items: [line(flush, 2, 10000)], checkout: true, orderId: await order(1, true) }) // paid
  await cart('2001-03-20T10:00:00+05:30', { items: [line(flush, 3, 10000)], checkout: true, orderId: await order(2, false) }) // left at payment
  await cart('2001-03-21T10:00:00+05:30', { items: [] }) // emptied: not a cart
  await cart('2001-02-20T10:00:00+05:30', { items: [line(green, 1, 6000)] }) // previous period
})

afterAll(async () => {
  if (!available) return
  if (ids.length) await db.delete(carts).where(inArray(carts.id, ids))
  if (orderIds.length) await db.delete(orders).where(inArray(orders.id, orderIds))
  await db.delete(users).where(eq(users.email, `${TAG}.shopper@example.test`))
})

const march = () => periods({ from: '2001-03-01', to: '2001-03-31' }, NOW)

describe('cart insights', () => {
  it('splits carts by where they were left, with their value', async () => {
    if (!available) return
    const { current, previous } = march()
    const d = await cartInsights(current, previous, NOW)
    expect(d.current).toEqual({
      carts: 4,
      checkout: 3,
      ordered: 2,
      paid: 1,
      active: 0,
      leftBeforeCheckout: 1,
      leftAtCheckout: 1,
      leftAtPayment: 1,
      leftBehind: 3,
      leftBehindValue: 62000,
      signedInLeftBehind: 1,
      paidValue: 20000,
      clipped: false,
    })
    expect(d.previous).toMatchObject({ carts: 1, leftBehind: 1, leftBehindValue: 6000 })
    expect(d.window).toMatchObject({ keptSince: '2001-01-15', clipped: false, beforeKept: false })
  })

  it('counts the same carts as the Overview funnel', async () => {
    if (!available) return
    const { current, previous } = march()
    const [d, f] = await Promise.all([cartInsights(current, previous, NOW), funnel(current, NOW)])
    expect(f).toMatchObject({ carts: d.current.carts, checkout: d.current.checkout, ordered: d.current.ordered, paid: d.current.paid, abandoned: d.current.leftBehind })
  })

  it('ranks the teas left behind by carts, then value', async () => {
    if (!available) return
    const { current, previous } = march()
    const { teas } = await cartInsights(current, previous, NOW)
    expect(teas).toEqual([
      { slug: flush, name: flush, carts: 3, units: 5, value: 50000 },
      { slug: green, name: green, carts: 1, units: 2, value: 12000 },
    ])
  })

  it('only counts carts still kept, and drops a previous period that is gone', async () => {
    if (!available) return
    const later = new Date('2001-06-01T12:00:00+05:30')
    const { current, previous } = periods({ from: '2001-03-01', to: '2001-03-31' }, later)
    const d = await cartInsights(current, previous, later)
    expect(d.window).toMatchObject({ keptSince: '2001-03-03', clipped: true, beforeKept: false })
    expect(d.current).toMatchObject({ carts: 3, leftBeforeCheckout: 0, clipped: true })
    expect(d.previous).toBeNull()

    const gone = periods({ from: '2001-01-01', to: '2001-01-31' }, later)
    const e = await cartInsights(gone.current, gone.previous, later)
    expect(e.window.beforeKept).toBe(true)
    expect(e.current.carts).toBe(0)
    expect(e.teas).toEqual([])
  })
})
