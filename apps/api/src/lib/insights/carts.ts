import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { carts, orders } from '../../db/schema-commerce.js'
import { ABANDONED_AFTER_MINUTES, CART_RETENTION_DAYS, cartStatusSql } from '../../routes/carts.js'
import { DAY_MS, istDay, type Period } from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Carts: what shoppers put in a cart and left behind.
 *
 *  Cart          a synced cart with something in it (or that became an
 *                order), started in the period, within the 90 days carts
 *                are kept. Overview's funnel counts the same carts.
 *  Status        the Carts tab's rule (routes/carts.ts): abandoned when
 *                untouched for 60 minutes without an order; payment
 *                abandoned when it became an order that was never paid
 *  Left behind   abandoned or payment abandoned
 *  Value         the cart subtotal, priced from the catalogue at its last
 *                sync, before discounts and shipping
 *
 * Carts carry no source, address or order filters, so the Insights filters
 * do not apply here.
 * ──────────────────────────────────────────────────────────────────────────── */

export const TOP_TEAS = 15
const num = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)

/** The part of a period carts still exist for. */
export function cartWindow(p: Period, now = new Date()) {
  const keptFrom = new Date(now.getTime() - CART_RETENTION_DAYS * DAY_MS)
  const from = p.start > keptFrom ? p.start : keptFrom
  return { from, keptFrom, clipped: p.start < keptFrom, empty: from >= p.end }
}

/** Carts that count, started between `from` and `to`. */
export const cartsStarted = (from: Date, to: Date) => and(sql`(${carts.itemCount} > 0 or ${carts.orderId} is not null)`, gte(carts.createdAt, from), lt(carts.createdAt, to))

const leftBehind = sql`${cartStatusSql} in ('abandoned', 'payment_abandoned')`

const EMPTY = { carts: 0, checkout: 0, ordered: 0, paid: 0, active: 0, leftBeforeCheckout: 0, leftAtCheckout: 0, leftAtPayment: 0, leftBehind: 0, leftBehindValue: 0, signedInLeftBehind: 0, paidValue: 0 }

/** Counts and values for carts started in a period. */
async function summary(p: Period, now: Date) {
  const w = cartWindow(p, now)
  if (w.empty) return { ...EMPTY, clipped: w.clipped }
  const [row] = await db
    .select({
      carts: num(sql`count(*)`),
      checkout: num(sql`count(${carts.checkoutStartedAt})`),
      ordered: num(sql`count(${carts.orderId})`),
      paid: num(sql`count(${orders.paidAt})`),
      active: num(sql`count(*) filter (where ${cartStatusSql} = 'active')`),
      leftBeforeCheckout: num(sql`count(*) filter (where ${cartStatusSql} = 'abandoned' and ${carts.checkoutStartedAt} is null)`),
      leftAtCheckout: num(sql`count(*) filter (where ${cartStatusSql} = 'abandoned' and ${carts.checkoutStartedAt} is not null)`),
      leftAtPayment: num(sql`count(*) filter (where ${cartStatusSql} = 'payment_abandoned')`),
      leftBehind: num(sql`count(*) filter (where ${leftBehind})`),
      leftBehindValue: num(sql`sum(${carts.subtotal}) filter (where ${leftBehind})`),
      signedInLeftBehind: num(sql`count(*) filter (where ${leftBehind} and ${carts.userId} is not null)`),
      paidValue: num(sql`sum(${carts.subtotal}) filter (where ${orders.paidAt} is not null)`),
    })
    .from(carts)
    .leftJoin(orders, eq(carts.orderId, orders.id))
    .where(cartsStarted(w.from, p.end))
  return { ...row, clipped: w.clipped }
}

/** The teas most often left behind, from the carts' line snapshots. */
async function teasLeftBehind(p: Period, now: Date) {
  const w = cartWindow(p, now)
  if (w.empty) return []
  const line = sql`line`
  const slug = sql<string>`${line}->>'productSlug'`
  return db
    .select({
      slug,
      name: sql<string>`max(${line}->>'productName')`,
      carts: num(sql`count(distinct ${carts.id})`),
      units: num(sql`sum((${line}->>'quantity')::int)`),
      value: num(sql`sum((${line}->>'quantity')::int * (${line}->>'unitPrice')::int)`),
    })
    .from(carts)
    .leftJoin(orders, eq(carts.orderId, orders.id))
    .innerJoin(sql`jsonb_array_elements(${carts.items}) as ${line}`, sql`true`)
    .where(and(cartsStarted(w.from, p.end), leftBehind))
    .groupBy(slug)
    .orderBy(desc(sql`count(distinct ${carts.id})`), desc(sql`sum((${line}->>'quantity')::int * (${line}->>'unitPrice')::int)`), slug)
    .limit(TOP_TEAS)
}

export async function cartInsights(current: Period, previous: Period, now = new Date()) {
  const [thisPeriod, before, teas] = await Promise.all([summary(current, now), summary(previous, now), teasLeftBehind(current, now)])
  const w = cartWindow(current, now)
  const prevWindow = cartWindow(previous, now)
  return {
    window: { keptSince: istDay(w.keptFrom), clipped: w.clipped, beforeKept: w.empty, keptDays: CART_RETENTION_DAYS, abandonedAfterMinutes: ABANDONED_AFTER_MINUTES },
    current: thisPeriod,
    // A previous period carts no longer exist for is not compared at all.
    previous: prevWindow.empty || prevWindow.clipped ? null : before,
    teas,
  }
}
