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
  size?: string
}

/** One paid order at an exact instant. */
async function order(paidAt: string, opts: { total: number; lines: Line[]; status?: 'paid' | 'cancelled' | 'delivered'; state?: string | null; attribution?: object | null; email?: string; city?: string; postal?: string }) {
  n += 1
  const [row] = await db
    .insert(orders)
    .values({
      number: `T-${TAG}-${n}`,
      email: opts.email ?? `${TAG}.buyer${n}@example.test`,
      status: opts.status ?? 'paid',
      shippingName: 'Test Buyer',
      shippingLine1: '1 Tea Lane',
      shippingCity: opts.city ?? 'Darjeeling',
      shippingPostalCode: opts.postal ?? '734101',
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
      variantSize: line.size ?? '100 g',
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
  // April: a tea no longer in the catalogue, and a pack size written differently.
  await order('2001-04-10T12:00:00+05:30', { total: 19000, lines: [{ slug: `${TAG}-retired`, quantity: 2, unitPrice: 5000 }, { slug: flush, quantity: 1, unitPrice: 9000, size: '100G' }] })
  // May then June: enough units in both for momentum to be read.
  await order('2001-05-15T12:00:00+05:30', { total: 60000, lines: [{ slug: flush, quantity: 6, unitPrice: 10000 }] })
  await order('2001-06-15T12:00:00+05:30', { total: 80000, lines: [{ slug: flush, quantity: 8, unitPrice: 10000 }] })
  // 2002, for customers. Ann is a guest who comes back in March typing her email differently;
  // the customer account (signed up above) orders twice in March; Cal orders once; Dee pays at
  // 00:15 on 1 April India time, still 31 March in UTC.
  const ann = `${TAG}.ann@example.test`
  await order('2002-01-10T12:00:00+05:30', { total: 10000, lines: [{ slug: flush, quantity: 1, unitPrice: 10000 }], email: ann })
  await order('2002-03-05T12:00:00+05:30', { total: 20000, lines: [{ slug: flush, quantity: 2, unitPrice: 10000 }], email: `  ${ann.toUpperCase()} ` })
  await order('2002-03-10T12:00:00+05:30', { total: 30000, lines: [{ slug: flush, quantity: 3, unitPrice: 10000 }], email: `${TAG}.customer@example.test` })
  await order('2002-03-12T12:00:00+05:30', { total: 40000, lines: [{ slug: flush, quantity: 4, unitPrice: 10000 }], email: `${TAG}.customer@example.test` })
  await order('2002-03-20T12:00:00+05:30', { total: 50000, lines: [{ slug: green, quantity: 5, unitPrice: 10000 }], email: `${TAG}.cal@example.test`, attribution: { source: 'Insta' } })
  await order('2002-04-01T00:15:00+05:30', { total: 60000, lines: [{ slug: flush, quantity: 6, unitPrice: 10000 }], email: `${TAG}.dee@example.test` })
  // May 2003, for sources: seven sources, two of them the same name in different case.
  const may = [
    ['Insta', 70000],
    ['INSTA', 10000],
    ['google', 60000],
    ['newsletter', 50000],
    ['whatsapp', 40000],
    ['youtube', 30000],
    ['pinterest', 20000],
    ['reddit', 5000],
  ] as const
  // February 2004, for places: one town typed two ways, one pincode with and without a space.
  await order('2004-02-10T12:00:00+05:30', { total: 15000, lines: [{ slug: flush, quantity: 1, unitPrice: 15000 }], city: '  kalimpong ', postal: '734 301' })
  await order('2004-02-11T12:00:00+05:30', { total: 25000, lines: [{ slug: flush, quantity: 1, unitPrice: 25000 }], city: 'KALIMPONG', postal: '734301' })
  for (const [source, total] of may) {
    await order('2003-05-10T12:00:00+05:30', { total, lines: [{ slug: flush, quantity: 1, unitPrice: total }], attribution: { source, medium: 'social', campaign: source === 'Insta' ? 'Spring' : null } })
  }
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

const productsView = async (query: string, cookie = admin) => (await app.inject({ method: 'GET', url: `/v1/admin/insights/products?${query}`, headers: { cookie } })).json()
type P = { slug: string; units: number; revenue: number; orders: number; previousUnits: number; momentum: string; changePercent: number | null; state: string; category: string; variants: { size: string; units: number }[] }
const bySlug = (d: { products: P[] }, slug: string) => d.products.find((p) => p.slug === slug)

describe('insights products', () => {
  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/products', headers: { cookie: customer } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/products', headers: { cookie: manager } })).statusCode).toBe(200)
  })

  it('lists teas on sale with zeros for an empty period, and no pack sizes', async () => {
    if (!available) return
    const d = await productsView('from=2000-06-01&to=2000-06-30')
    expect(d.totals).toEqual({ revenue: 0, units: 0, orders: 0, productsSold: 0 })
    expect(d.packSizes).toEqual([])
    expect(d.categories).toEqual([])
    expect(d.products.length).toBeGreaterThan(0)
    expect(d.products.every((p: P) => p.units === 0 && p.state === 'on-sale')).toBe(true)
  })

  it('counts order lines of paid orders, leaving out cancelled ones', async () => {
    if (!available) return
    const d = await productsView('from=2001-03-01&to=2001-03-31')
    expect(bySlug(d, flush)).toMatchObject({ units: 2, revenue: 18000, orders: 2, previousUnits: 4, momentum: 'small-base', changePercent: null })
    expect(bySlug(d, green)).toMatchObject({ units: 2, revenue: 12000, orders: 1 })
    expect(d.totals).toEqual({ revenue: 30000, units: 4, orders: 2, productsSold: 2 })
    expect(d.products[0].slug).toBe(flush)
    expect(d.packSizes).toEqual([{ size: '100 g', units: 4, revenue: 30000, orders: 2 }])
  })

  it('matches the sales report top products', async () => {
    if (!available) return
    const d = await productsView('from=2001-03-01&to=2001-03-31')
    const report = (await app.inject({ method: 'GET', url: '/v1/admin/reports/sales?from=2001-03-01&to=2001-03-31', headers: { cookie: admin } })).json()
    for (const top of report.topProducts) expect(bySlug(d, top.productSlug)).toMatchObject({ units: top.units, revenue: top.revenue })
  })

  it('keeps a tea that left the catalogue, and matches pack sizes without case or spaces', async () => {
    if (!available) return
    const d = await productsView('from=2001-04-01&to=2001-04-30')
    expect(bySlug(d, `${TAG}-retired`)).toMatchObject({ state: 'gone', category: 'No longer in the catalogue', units: 2, revenue: 10000 })
    expect(d.packSizes).toHaveLength(1)
    expect(d.packSizes[0]).toMatchObject({ units: 3, orders: 1 })
    // A category filter only counts that category's lines, so the retired tea drops out.
    const flushOnly = await productsView(`from=2001-04-01&to=2001-04-30&category=${encodeURIComponent('First Flush')}`)
    expect(bySlug(flushOnly, `${TAG}-retired`)).toBeUndefined()
    expect(flushOnly.totals).toMatchObject({ revenue: 9000, units: 1, orders: 1 })
  })

  it('reads momentum only with enough units in both periods', async () => {
    if (!available) return
    expect(bySlug(await productsView('from=2001-06-01&to=2001-06-30'), flush)).toMatchObject({ units: 8, previousUnits: 6, momentum: 'rising', changePercent: 33 })
  })

  it('filters by category, source and state', async () => {
    if (!available) return
    const greenOnly = await productsView(`from=2001-03-01&to=2001-03-31&category=${encodeURIComponent('Green Tea')}`)
    expect(greenOnly.totals).toMatchObject({ revenue: 12000, units: 2, orders: 1 })
    expect(greenOnly.products.every((p: P) => p.category === 'Green Tea')).toBe(true)
    expect((await productsView('from=2001-03-01&to=2001-03-31&source=instagram')).totals).toMatchObject({ units: 3, orders: 1 })
    expect((await productsView('from=2001-03-01&to=2001-03-31&state=Odisha')).totals).toMatchObject({ revenue: 20000, orders: 1 })
  })
})

const customersView = async (query: string, cookie = admin) => (await app.inject({ method: 'GET', url: `/v1/admin/insights/customers?${query}`, headers: { cookie } })).json()

describe('insights customers', () => {
  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/customers', headers: { cookie: customer } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/customers', headers: { cookie: manager } })).statusCode).toBe(200)
  })

  it('gives zeros and no median for an empty period', async () => {
    if (!available) return
    const d = await customersView('from=2000-06-01&to=2000-06-30')
    expect(d.current).toEqual({ customers: 0, newCustomers: 0, returningCustomers: 0, accounts: 0, guests: 0, orderedAgain: 0, firstOrders: 0, firstOrderRevenue: 0, repeatOrders: 0, repeatOrderRevenue: 0 })
    expect(d.secondOrders.medianDays).toBeNull()
    expect(d.secondOrders.buckets.every((b: { customers: number }) => b.customers === 0)).toBe(true)
    expect(d.topCustomers).toEqual([])
  })

  it('counts one customer per normalised email, splitting new from returning and guests from accounts', async () => {
    if (!available) return
    const d = await customersView('from=2002-03-01&to=2002-03-31')
    expect(d.current).toEqual({
      customers: 3,
      newCustomers: 2,
      returningCustomers: 1,
      accounts: 1,
      guests: 2,
      orderedAgain: 2,
      firstOrders: 2,
      firstOrderRevenue: 80000,
      repeatOrders: 2,
      repeatOrderRevenue: 60000,
    })
    expect(d.previous.customers).toBe(0)
  })

  it('measures the time to a second order', async () => {
    if (!available) return
    const { secondOrders } = await customersView('from=2002-03-01&to=2002-03-31')
    expect(secondOrders.customers).toBe(2)
    expect(secondOrders.medianDays).toBe(28)
    const at = (upTo: number) => secondOrders.buckets.find((b: { upToDays: number | null }) => b.upToDays === upTo).customers
    expect(at(7)).toBe(1)
    expect(at(56)).toBe(1)
  })

  it('ranks top customers by what they paid, with contacts only for those allowed', async () => {
    if (!available) return
    const full = await customersView('from=2002-03-01&to=2002-03-31')
    expect(full.meta.contactsMasked).toBe(false)
    expect(full.topCustomers.map((c: { revenue: number }) => c.revenue)).toEqual([70000, 50000, 20000])
    expect(full.topCustomers[0]).toMatchObject({ email: `${TAG}.customer@example.test`, account: true, orders: 2, ordersEver: 2, firstOrderDay: '2002-03-10', lastOrderDay: '2002-03-12' })
    expect(full.topCustomers[2]).toMatchObject({ email: `${TAG}.ann@example.test`, account: false, orders: 1, ordersEver: 2, firstOrderDay: '2002-01-10' })

    const masked = await customersView('from=2002-03-01&to=2002-03-31', manager)
    expect(masked.meta.contactsMasked).toBe(true)
    expect(masked.topCustomers[0].email).toBe('i•••@example.test')
    expect(JSON.stringify(masked)).not.toContain(TAG)
  })

  it('filters, and places an order paid at 00:15 India time on 1 April in April', async () => {
    if (!available) return
    expect((await customersView('from=2002-03-01&to=2002-03-31&source=insta')).current).toMatchObject({ customers: 1, newCustomers: 1, firstOrders: 1 })
    expect((await customersView('from=2002-04-01&to=2002-04-01')).current).toMatchObject({ customers: 1, newCustomers: 1 })
    expect((await customersView('from=2002-03-31&to=2002-03-31')).current.customers).toBe(0)
  })
})

const sourcesView = async (query: string, cookie = admin) => (await app.inject({ method: 'GET', url: `/v1/admin/insights/sources?${query}`, headers: { cookie } })).json()

describe('insights sources', () => {
  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/sources', headers: { cookie: customer } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/sources', headers: { cookie: manager } })).statusCode).toBe(200)
  })

  it('gives zeros and no series for an empty period', async () => {
    if (!available) return
    const d = await sourcesView('from=2000-06-01&to=2000-06-30')
    expect(d.totals).toMatchObject({ orders: 0, revenue: 0, sources: 0, knownOrders: 0 })
    expect(d.sources).toEqual([])
    expect(d.daily.series).toEqual([])
    expect(d.daily.days).toHaveLength(30)
  })

  it('adds up to Overview revenue, cancelled-after-payment orders included', async () => {
    if (!available) return
    const d = await sourcesView('from=2001-03-01&to=2001-03-31')
    const o = await overview('from=2001-03-01&to=2001-03-31')
    expect(d.totals).toMatchObject({ orders: o.current.orders, revenue: o.current.gross, sources: 3, knownOrders: 2, firstOrders: 3 })
    const by = (key: string) => d.sources.find((s: { key: string }) => s.key === key)
    expect(by('facebook')).toMatchObject({ orders: 1, revenue: 30000, averageOrder: 30000 })
    expect(by('instagram')).toMatchObject({ label: 'Instagram', orders: 1, revenue: 20000 })
    expect(by('direct or unknown')).toMatchObject({ orders: 1, revenue: 10000, previousOrders: 1, previousRevenue: 40000 })
    expect(d.campaigns.map((c: { source: string; medium: string }) => `${c.source}/${c.medium}`).sort()).toEqual(['Instagram/social', 'facebook/paid'])
  })

  it('draws each day in India time', async () => {
    if (!available) return
    const d = await sourcesView('from=2001-03-01&to=2001-03-31')
    const insta = d.daily.series.find((s: { key: string }) => s.key === 'instagram')
    expect(insta.revenue[d.daily.days.indexOf('2001-03-02')]).toBe(20000)
    const direct = d.daily.series.find((s: { key: string }) => s.key === 'direct or unknown')
    expect(direct.revenue[d.daily.days.indexOf('2001-03-01')]).toBe(10000)
  })

  it('groups names without case and folds all but the top five into everything else', async () => {
    if (!available) return
    const d = await sourcesView('from=2003-05-01&to=2003-05-31')
    expect(d.sources[0]).toMatchObject({ key: 'insta', orders: 2, revenue: 80000 })
    expect(d.totals.sources).toBe(7)
    expect(d.daily.series.map((s: { key: string }) => s.key)).toEqual(['insta', 'google', 'newsletter', 'whatsapp', 'youtube', '__other'])
    const other = d.daily.series.at(-1)
    expect(other.revenue.reduce((a: number, b: number) => a + b, 0)).toBe(25000)
    const all = d.daily.series.flatMap((s: { revenue: number[] }) => s.revenue).reduce((a: number, b: number) => a + b, 0)
    expect(all).toBe(d.totals.revenue)
    // Campaign rows split by campaign within a source.
    expect(d.campaigns.filter((c: { source: string }) => c.source.toLowerCase() === 'insta')).toHaveLength(2)
  })

  it('filters by source', async () => {
    if (!available) return
    const d = await sourcesView('from=2003-05-01&to=2003-05-31&source=INSTA')
    expect(d.sources).toHaveLength(1)
    expect(d.totals).toMatchObject({ orders: 2, revenue: 80000 })
  })
})

const geographyView = async (query: string, cookie = admin) => (await app.inject({ method: 'GET', url: `/v1/admin/insights/geography?${query}`, headers: { cookie } })).json()

describe('insights geography', () => {
  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/geography', headers: { cookie: customer } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/v1/admin/insights/geography', headers: { cookie: manager } })).statusCode).toBe(200)
  })

  it('gives zeros for an empty period', async () => {
    if (!available) return
    const d = await geographyView('from=2000-06-01&to=2000-06-30')
    expect(d.totals).toEqual({ orders: 0, revenue: 0, states: 0, unplacedOrders: 0 })
    expect(d.states).toEqual([])
    expect(d.cities).toEqual([])
    expect(d.pincodes).toEqual([])
  })

  it('adds up to Overview, naming states officially and keeping unplaced orders visible', async () => {
    if (!available) return
    const d = await geographyView('from=2001-03-01&to=2001-03-31')
    const o = await overview('from=2001-03-01&to=2001-03-31')
    expect(d.totals).toEqual({ orders: o.current.orders, revenue: o.current.gross, states: 2, unplacedOrders: 1 })
    const by = (state: string) => d.states.find((s: { state: string }) => s.state === state)
    expect(by('Odisha')).toMatchObject({ orders: 1, revenue: 20000, customers: 1 })
    expect(by('Not given')).toMatchObject({ orders: 1, revenue: 30000 })
    expect(by('West Bengal')).toMatchObject({ orders: 1, revenue: 10000, previousOrders: 0 })
    expect((await geographyView('from=2001-02-01&to=2001-02-28')).totals).toMatchObject({ states: 0, unplacedOrders: 1 })
  })

  it('keeps a city name apart across states, and groups one pincode', async () => {
    if (!available) return
    const d = await geographyView('from=2001-03-01&to=2001-03-31')
    expect(d.cities.map((c: { city: string; state: string }) => `${c.city}/${c.state}`).sort()).toEqual(['Darjeeling/Not given', 'Darjeeling/Odisha', 'Darjeeling/West Bengal'])
    expect(d.pincodes).toEqual([expect.objectContaining({ pincode: '734101', city: 'Darjeeling', orders: 3, revenue: 60000 })])
  })

  it('matches a city without case or spaces, and a pincode without its space', async () => {
    if (!available) return
    const d = await geographyView('from=2004-02-01&to=2004-02-29')
    expect(d.cities).toEqual([expect.objectContaining({ city: 'Kalimpong', state: 'West Bengal', orders: 2, revenue: 40000, averageOrder: 20000 })])
    expect(d.pincodes).toEqual([expect.objectContaining({ pincode: '734301', orders: 2 })])
  })

  it('filters by state', async () => {
    if (!available) return
    const d = await geographyView('from=2001-03-01&to=2001-03-31&state=Odisha')
    expect(d.states.map((s: { state: string }) => s.state)).toEqual(['Odisha'])
    expect(d.cities).toHaveLength(1)
  })
})

describe('insights carts', () => {
  const cartsView = async (query: string, cookie = admin) => app.inject({ method: 'GET', url: `/v1/admin/insights/carts?${query}`, headers: { cookie } })

  it('is open to managers, closed to customers', async () => {
    if (!available) return
    expect((await cartsView('', customer)).statusCode).toBe(403)
    expect((await cartsView('', manager)).statusCode).toBe(200)
  })

  it('says when a period is older than the carts kept, with zeros and no comparison', async () => {
    if (!available) return
    const d = (await cartsView('from=2001-03-01&to=2001-03-31')).json()
    expect(d.window).toMatchObject({ clipped: true, beforeKept: true, keptDays: 90, abandonedAfterMinutes: 60 })
    expect(d.current.carts).toBe(0)
    expect(d.previous).toBeNull()
    expect(d.teas).toEqual([])
  })
})
