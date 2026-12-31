import { desc, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { orders } from '../../db/schema-commerce.js'
import { STATE_NOT_GIVEN, STATE_UNKNOWN, averageOf, customerKeySql, paidIn, stateSql, type InsightsQuery, type Period } from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Geography: where orders are shipped.
 *
 *  Paid orders and revenue as in Overview, by the shipping address.
 *  State      the official name, "Not given" or "Not recognised" (metrics.ts)
 *  City       the shipping city without case or extra spaces, kept apart by
 *             state, since a name can repeat across states
 *  Pincode    the shipping postal code with spaces removed
 *  Customers  distinct normalised emails
 * ──────────────────────────────────────────────────────────────────────────── */

export const TOP_PLACES = 20

const num = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)
const cityKey = sql<string>`lower(regexp_replace(btrim(${orders.shippingCity}), '\\s+', ' ', 'g'))`
const pincodeKey = sql<string>`regexp_replace(${orders.shippingPostalCode}, '\\s', '', 'g')`

async function byState(p: Period, query: InsightsQuery) {
  return db
    .select({
      state: stateSql,
      orders: num(sql`count(*)`),
      revenue: num(sql`sum(${orders.total})`),
      customers: num(sql`count(distinct ${customerKeySql})`),
    })
    .from(orders)
    .where(paidIn(p, query))
    .groupBy(stateSql)
    .orderBy(desc(sql`sum(${orders.total})`), stateSql)
}

export async function geographyInsights(current: Period, previous: Period, query: InsightsQuery) {
  const [now, before, cities, pincodes] = await Promise.all([
    byState(current, query),
    byState(previous, query),
    db
      .select({
        city: sql<string>`initcap(min(${cityKey}))`,
        state: stateSql,
        orders: num(sql`count(*)`),
        revenue: num(sql`sum(${orders.total})`),
        customers: num(sql`count(distinct ${customerKeySql})`),
      })
      .from(orders)
      .where(paidIn(current, query))
      .groupBy(cityKey, stateSql)
      .orderBy(desc(sql`sum(${orders.total})`), desc(sql`count(*)`), cityKey)
      .limit(TOP_PLACES),
    db
      .select({
        pincode: pincodeKey,
        city: sql<string>`initcap(mode() within group (order by ${cityKey}))`,
        state: sql<string>`mode() within group (order by ${stateSql})`,
        orders: num(sql`count(*)`),
        revenue: num(sql`sum(${orders.total})`),
        customers: num(sql`count(distinct ${customerKeySql})`),
      })
      .from(orders)
      .where(paidIn(current, query))
      .groupBy(pincodeKey)
      .orderBy(desc(sql`sum(${orders.total})`), desc(sql`count(*)`), pincodeKey)
      .limit(TOP_PLACES),
  ])
  const previousByState = new Map(before.map((r) => [r.state, r]))
  const states = now.map((r) => ({
    ...r,
    averageOrder: averageOf(r.revenue, r.orders),
    previousOrders: previousByState.get(r.state)?.orders ?? 0,
    previousRevenue: previousByState.get(r.state)?.revenue ?? 0,
  }))
  const unplaced = states.filter((s) => s.state === STATE_NOT_GIVEN || s.state === STATE_UNKNOWN)
  return {
    totals: {
      orders: states.reduce((a, s) => a + s.orders, 0),
      revenue: states.reduce((a, s) => a + s.revenue, 0),
      states: states.length - unplaced.length,
      unplacedOrders: unplaced.reduce((a, s) => a + s.orders, 0),
    },
    states,
    cities: cities.map((c) => ({ ...c, averageOrder: averageOf(c.revenue, c.orders) })),
    pincodes: pincodes.map((c) => ({ ...c, averageOrder: averageOf(c.revenue, c.orders) })),
  }
}
