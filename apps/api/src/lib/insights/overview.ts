import { and, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { productVariants, products } from '../../db/schema.js'
import { carts, emailOutbox, orderItems, orders, refunds, returnRequests, shipments } from '../../db/schema-commerce.js'
import { CART_RETENTION_DAYS, cartStatusSql } from '../../routes/carts.js'
import { getStoreSettings } from '../settings.js'
import { cartWindow, cartsStarted } from './carts.js'
import { DEMO_CART_PREFIX } from '../../db/seed-demo-guard.js'
import {
  SMALL_SAMPLE,
  averageOf,
  daysOf,
  istDaySql,
  lineInCategory,
  orderFilters,
  paidIn,
  type InsightsQuery,
  type Period,
} from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Overview: headline figures against the previous period, the
 * daily trend, the order funnel and what needs action today.
 * ──────────────────────────────────────────────────────────────────────────── */

const int = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)

/** Paid orders, cancelled-after-payment, gross, units and refunds for one period. */
export async function headline(p: Period, query: InsightsQuery) {
  const [[o], [u], [r]] = await Promise.all([
    db
      .select({
        orders: int(sql`count(*)`),
        gross: int(sql`sum(${orders.total})`),
        cancelled: int(sql`count(*) filter (where ${orders.status} = 'cancelled' or (${orders.status} = 'refunded' and ${orders.cancelledAt} is not null))`),
      })
      .from(orders)
      .where(paidIn(p, query)),
    db
      .select({ units: int(sql`sum(${orderItems.quantity})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(paidIn(p, query), lineInCategory(query, orderItems.productSlug))),
    db
      .select({ refunds: int(sql`sum(${refunds.amount})`) })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .where(and(eq(refunds.status, 'processed'), gte(refunds.processedAt, p.start), lt(refunds.processedAt, p.end), ...orderFilters(query))),
  ])
  return {
    orders: o.orders,
    gross: o.gross,
    units: u.units,
    refunds: r.refunds,
    net: Math.max(0, o.gross - r.refunds),
    averageOrder: averageOf(o.gross, o.orders),
    cancelledAfterPayment: o.cancelled,
  }
}

/** One row per India day: orders, gross, units, refunds. Days without sales are zeros. */
export async function dailySeries(p: Period, query: InsightsQuery) {
  const paidDay = istDaySql(orders.paidAt)
  const refundDay = istDaySql(sql`${refunds.processedAt}`)
  const [byOrder, byUnit, byRefund] = await Promise.all([
    db
      .select({ day: paidDay, orders: int(sql`count(*)`), gross: int(sql`sum(${orders.total})`) })
      .from(orders)
      .where(paidIn(p, query))
      .groupBy(paidDay),
    db
      .select({ day: paidDay, units: int(sql`sum(${orderItems.quantity})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(paidIn(p, query), lineInCategory(query, orderItems.productSlug)))
      .groupBy(paidDay),
    db
      .select({ day: refundDay, refunds: int(sql`sum(${refunds.amount})`) })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .where(and(eq(refunds.status, 'processed'), gte(refunds.processedAt, p.start), lt(refunds.processedAt, p.end), ...orderFilters(query)))
      .groupBy(refundDay),
  ])
  const o = new Map(byOrder.map((r) => [r.day, r]))
  const u = new Map(byUnit.map((r) => [r.day, r.units]))
  const f = new Map(byRefund.map((r) => [r.day, r.refunds]))
  return daysOf(p).map((day) => ({ day, orders: o.get(day)?.orders ?? 0, gross: o.get(day)?.gross ?? 0, units: u.get(day) ?? 0, refunds: f.get(day) ?? 0 }))
}

/**
 * Carts started in the period (within the 90 days carts are kept), and how
 * far they got. Carts carry no source or address, so the filters do not apply.
 */
export async function funnel(p: Period, now = new Date()) {
  const { from, clipped, empty } = cartWindow(p, now)
  if (empty) return { carts: 0, checkout: 0, ordered: 0, paid: 0, delivered: 0, abandoned: 0, clipped, keptDays: CART_RETENTION_DAYS }
  const [row] = await db
    .select({
      carts: int(sql`count(*)`),
      checkout: int(sql`count(${carts.checkoutStartedAt})`),
      ordered: int(sql`count(${carts.orderId})`),
      paid: int(sql`count(${orders.paidAt})`),
      delivered: int(sql`count(*) filter (where ${orders.status} = 'delivered')`),
      abandoned: int(sql`count(*) filter (where ${cartStatusSql} in ('abandoned', 'payment_abandoned'))`),
    })
    .from(carts)
    .leftJoin(orders, eq(carts.orderId, orders.id))
    .where(cartsStarted(from, p.end))
  return { ...row, clipped, keptDays: CART_RETENTION_DAYS }
}

export interface Exception {
  key: string
  label: string
  count: number
  /** The admin section that fixes it, and an order status to pre-filter. */
  section: 'orders' | 'returns' | 'inventory' | 'settings'
  orderStatus?: 'paid' | 'shipped' | 'cancelled'
}

/** What needs action now, whatever the period. Thresholds are fixed and named in each label. */
export async function exceptions(options: { includeOutbox: boolean }, now = new Date()): Promise<Exception[]> {
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000)
  const { lowStockThreshold } = await getStoreSettings()
  const count = int(sql`count(*)`)
  const [[unpacked], [inTransit], [shipErrors], [requests], [stuckRefunds], [owed], [low], outbox] = await Promise.all([
    db.select({ n: count }).from(orders).where(and(eq(orders.status, 'paid'), lt(orders.paidAt, hoursAgo(48)))),
    db.select({ n: count }).from(orders).where(and(eq(orders.status, 'shipped'), lt(orders.shippedAt, hoursAgo(24 * 10)))),
    db.select({ n: count }).from(shipments).where(and(sql`${shipments.lastError} is not null`, sql`${shipments.status} not in ('delivered', 'cancelled')`)),
    db.select({ n: count }).from(returnRequests).where(eq(returnRequests.status, 'requested')),
    db.select({ n: count }).from(refunds).where(and(inArray(refunds.status, ['pending', 'failed']), gte(refunds.createdAt, hoursAgo(24 * 30)))),
    // Cancelled after payment, with captured money not yet refunded or being refunded.
    db
      .select({ n: count })
      .from(orders)
      .where(
        and(
          eq(orders.status, 'cancelled'),
          sql`${orders.paidAt} is not null`,
          sql`(select coalesce(sum(pay.amount), 0) from payments pay where pay.order_id = ${orders.id} and pay.status = 'captured')
            > (select coalesce(sum(r.amount), 0) from refunds r where r.order_id = ${orders.id} and r.status <> 'failed')`,
        ),
      ),
    db
      .select({ n: count })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(lte(productVariants.stock, lowStockThreshold), eq(products.status, 'active'), isNull(products.archivedAt))),
    options.includeOutbox ? db.select({ n: count }).from(emailOutbox).where(eq(emailOutbox.status, 'failed')) : Promise.resolve([]),
  ])
  const list: Exception[] = [
    { key: 'unpacked', label: 'Paid more than 48 hours ago and not packed', count: unpacked.n, section: 'orders', orderStatus: 'paid' },
    { key: 'in-transit', label: 'Shipped more than 10 days ago and not delivered', count: inTransit.n, section: 'orders', orderStatus: 'shipped' },
    { key: 'shipment-errors', label: 'Courier bookings with an error', count: shipErrors.n, section: 'orders' },
    { key: 'requests', label: 'Return and cancellation requests waiting', count: requests.n, section: 'returns' },
    { key: 'refunds', label: 'Refunds pending or failed in the last 30 days', count: stuckRefunds.n, section: 'orders' },
    { key: 'owed', label: 'Cancelled after payment with money still to refund', count: owed.n, section: 'orders', orderStatus: 'cancelled' },
    { key: 'low-stock', label: `Packs on sale with ${lowStockThreshold} or fewer left`, count: low.n, section: 'inventory' },
  ]
  if (options.includeOutbox) list.push({ key: 'emails', label: 'Customer emails that failed to send', count: outbox[0]?.n ?? 0, section: 'settings' })
  return list
}

/** Demo orders from the local seed (never in production). */
export async function demoOrderCount() {
  const [row] = await db.select({ n: int(sql`count(*)`) }).from(orders).where(sql`${orders.number} like 'DEMO-%'`)
  return row.n
}

/** Carts written by the local demo seed (their ids carry its prefix). */
export async function demoCartCount() {
  const [row] = await db.select({ n: int(sql`count(*)`) }).from(carts).where(sql`${carts.id}::text like ${`${DEMO_CART_PREFIX}%`}`)
  return row.n
}

export const isSmallSample = (paidOrders: number) => paidOrders > 0 && paidOrders < SMALL_SAMPLE
