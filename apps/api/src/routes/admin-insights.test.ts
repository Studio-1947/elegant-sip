import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq, inArray, like } from 'drizzle-orm'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { products } from '../db/schema.js'
import { orderItems, orders, payments, refunds, users } from '../db/schema-commerce.js'
import { redis } from '../lib/sessions.js'

/*
 * Insights SQL. Every order here is placed in 2001, where nothing else in the
 * dev database lives, so exact figures can be asserted.
 */

const TAG = `ins${Date.now()}`
const PASSWORD = 'correct-horse-battery'

let app: FastifyInstance
let available = true
let admin = ''
let manager = ''
let customer = ''
let green = ''
let flush = ''
let n = 0

async function signIn(role: 'customer' | 'admin' | 'manager') {
  const email = `${TAG}.${role}@example.test`
  await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: `Insights ${role}`, email, password: PASSWORD } })
  if (role !== 'customer') await db.update(users).set({ role }).where(eq(users.email, email))
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PASSWORD } })
  return `es_session=${login.cookies.find((c) => c.name === 'es_session')!.value}`
}

interface Line {
  slug: string
  quantity: number
  unitPrice: number
}

/** One paid order at an exact instant. */
async function order(paidAt: string, opts: { total: number; lines: Line[]; status?: 'paid' | 'cancelled' | 'delivered'; state?: string | null; attribution?: object | null; email?: string }) {
  n += 1
  const [row] = await db
    .insert(orders)
    .values({
      number: `T-${TAG}-${n}`,
      email: opts.email ?? `${TAG}.buyer${n}@example.test`,
      status: opts.status ?? 'paid',
      shippingName: 'Test Buyer',
      shippingLine1: '1 Tea Lane',
      shippingCity: 'Darjeeling',
      shippingPostalCode: '734101',
      shippingState: opts.state === undefined ? 'West Bengal' : opts.state,
      subtotal: opts.total,
      shippingMethod: 'standard',
      shippingFee: 0,
      tax: 0,
      total: opts.total,
      attribution: opts.attribution ?? null,
      placedAt: new Date(paidAt),
      paidAt: new Date(paidAt),
      cancelledAt: opts.status === 'cancelled' ? new Date(paidAt) : null,
    })
    .returning({ id: orders.id })
  for (const line of opts.lines) {
    await db.insert(orderItems).values({
      orderId: row.id,
      productSlug: line.slug,
      productName: line.slug,
      variantSize: '100 g',
      sku: `${TAG}-${n}-${line.slug}`,
      imageSrc: '/x.webp',
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      lineTotal: line.unitPrice * line.quantity,
    })
  }
  return row.id
}

async function refund(orderId: string, amount: number, processedAt: string) {
  const [pay] = await db.insert(payments).values({ orderId, providerOrderId: `${TAG}-pay-${orderId}`, status: 'captured', amount: 100000 }).returning({ id: payments.id })
  await db.insert(refunds).values({ orderId, paymentId: pay.id, idempotencyKey: `${TAG}-${orderId}`, amount, status: 'processed', reason: 'test', processedAt: new Date(processedAt) })
}

const overview = async (query: string, cookie = admin) => (await app.inject({ method: 'GET', url: `/v1/admin/insights/overview?${query}`, headers: { cookie } })).json()

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  app = await buildApp()
  await app.ready()
  admin = await signIn('admin')
  manager = await signIn('manager')
  customer = await signIn('customer')
  const pick = async (category: string) => (await db.query.products.findFirst({ where: eq(products.category, category), columns: { slug: true } }))!.slug
  green = await pick('Green Tea')
  flush = await pick('First Flush')

  // March 2001, India time. 23:59 on 1 March and 00:01 on 2 March are 2 minutes apart in UTC.
  await order('2001-03-01T23:59:00+05:30', { total: 10000, lines: [{ slug: flush, quantity: 1, unitPrice: 10000 }] })
  await order('2001-03-02T00:01:00+05:30', { total: 20000, lines: [{ slug: green, quantity: 2, unitPrice: 6000 }, { slug: flush, quantity: 1, unitPrice: 8000 }], state: 'orissa', attribution: { source: 'Instagram', medium: 'social' } })
  await order('2001-03-10T12:00:00+05:30', { total: 30000, lines: [{ slug: flush, quantity: 3, unitPrice: 10000 }], status: 'cancelled', state: '  ', attribution: { click: 'meta' } })
  // Paid in February, refunded in March.
  const feb = await order('2001-02-15T12:00:00+05:30', { total: 40000, lines: [{ slug: flush, quantity: 4, unitPrice: 10000 }], state: 'Narnia' })
  await refund(feb, 15000, '2001-03-05T10:00:00+05:30')
})

afterAll(async () => {
  if (available) {
    const ids = (await db.select({ id: orders.id }).from(orders).where(like(orders.number, `T-${TAG}-%`))).map((r) => r.id)
    if (ids.length) {
      await db.delete(refunds).where(inArray(refunds.orderId, ids))
      await db.delete(orders).where(inArray(orders.id, ids))
    }
  }
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

describe('insights overview', () => {
  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/overview', headers: { cookie: manager } })).statusCode).toBe(200)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/overview', headers: { cookie: customer } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/overview' })).statusCode).toBe(401)
  })

  it('gives zeros, not guesses, for a period with nothing in it', async () => {
    if (!available) return
    const d = await overview('from=2000-06-01&to=2000-06-30')
    expect(d.current).toEqual({ orders: 0, gross: 0, units: 0, refunds: 0, net: 0, averageOrder: 0, cancelledAfterPayment: 0 })
    expect(d.daily).toHaveLength(30)
    expect(d.daily.every((day: { gross: number }) => day.gross === 0)).toBe(true)
    expect(d.meta.smallSample).toBe(false)
    // Carts older than 90 days are deleted, so the funnel says it cannot see that far back.
    expect(d.funnel).toMatchObject({ carts: 0, clipped: true, keptDays: 90 })
  })

  it('counts March in India time, cancellations in gross, and refunds when they were processed', async () => {
    if (!available) return
    const d = await overview('from=2001-03-01&to=2001-03-31')
    // Three orders paid in March (one later cancelled); the February order is out.
    expect(d.current).toMatchObject({ orders: 3, gross: 60000, units: 7, refunds: 15000, net: 45000, averageOrder: 20000, cancelledAfterPayment: 1 })
    const day = (s: string) => d.daily.find((x: { day: string }) => x.day === s)
    expect(day('2001-03-01')).toMatchObject({ orders: 1, gross: 10000 })
    expect(day('2001-03-02')).toMatchObject({ orders: 1, gross: 20000, units: 3 })
    expect(day('2001-03-05')).toMatchObject({ refunds: 15000 })
    expect(d.meta.smallSample).toBe(true)
    // The previous period is the 31 days just before.
    expect(d.previousPeriod).toEqual({ from: '2001-01-29', to: '2001-02-28', days: 31 })
    expect(d.previous).toMatchObject({ orders: 1, gross: 40000, refunds: 0 })
  })

  it('puts a minute before midnight and a minute after on different days', async () => {
    if (!available) return
    expect((await overview('from=2001-03-02&to=2001-03-02')).current.orders).toBe(1)
    expect((await overview('from=2001-03-01&to=2001-03-01')).current.orders).toBe(1)
  })

  it('agrees with the sales report when nothing is filtered', async () => {
    if (!available) return
    const d = await overview('from=2001-03-01&to=2001-03-31')
    const report = (await app.inject({ method: 'GET', url: '/v1/admin/reports/sales?from=2001-03-01&to=2001-03-31', headers: { cookie: admin } })).json()
    expect(d.current).toMatchObject({ orders: report.orders, gross: report.gross, units: report.units, refunds: report.refunds, net: report.net, averageOrder: report.averageOrder })
  })

  it('filters by normalised state, source and category', async () => {
    if (!available) return
    expect((await overview('from=2001-03-01&to=2001-03-31&state=Odisha')).current).toMatchObject({ orders: 1, gross: 20000 })
    expect((await overview('from=2001-03-01&to=2001-03-31&state=Not%20given')).current.orders).toBe(1)
    expect((await overview('from=2001-02-01&to=2001-02-28&state=Not%20recognised')).current.orders).toBe(1)
    expect((await overview('from=2001-03-01&to=2001-03-31&source=INSTAGRAM')).current.orders).toBe(1)
    expect((await overview('from=2001-03-01&to=2001-03-31&source=facebook')).current.orders).toBe(1)
    // Category: orders containing Green Tea; units count only Green Tea lines.
    expect((await overview(`from=2001-03-01&to=2001-03-31&category=${encodeURIComponent('Green Tea')}`)).current).toMatchObject({ orders: 1, gross: 20000, units: 2 })
    // Combined filters narrow further; a refund follows its order's filters.
    expect((await overview('from=2001-03-01&to=2001-03-31&state=Odisha&source=facebook')).current.orders).toBe(0)
    expect((await overview('from=2001-03-01&to=2001-03-31&state=West%20Bengal')).current.refunds).toBe(0)
  })

  it('rejects a backwards or over-long period', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/overview?from=2001-03-02&to=2001-03-01', headers: { cookie: admin } })).statusCode).toBe(400)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/overview?from=2000-01-01&to=2001-03-01', headers: { cookie: admin } })).statusCode).toBe(400)
  })

  it('lists exceptions, showing failed emails only to those who can fix them', async () => {
    if (!available) return
    const keys = (d: { exceptions: { key: string }[] }) => d.exceptions.map((e) => e.key)
    expect(keys(await overview(''))).toContain('emails')
    expect(keys(await overview('', manager))).not.toContain('emails')
  })

  it('offers filter values from the catalogue and from paid orders', async () => {
    if (!available) return
    const f = (await app.inject({ method: 'GET', url: '/v1/admin/insights/filters', headers: { cookie: admin } })).json()
    expect(f.categories).toEqual(expect.arrayContaining(['Green Tea', 'First Flush']))
    expect(Array.isArray(f.sources)).toBe(true)
  })
})
