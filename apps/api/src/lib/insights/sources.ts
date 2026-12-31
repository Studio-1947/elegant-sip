import { and, desc, eq, isNotNull, ne, or, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { orders } from '../../db/schema-commerce.js'
import { ranked } from './customers.js'
import { DIRECT, averageOf, campaignSql, daysOf, istDaySql, mediumSql, paidIn, sourceKeySql, sourceLabelSql, type InsightsQuery, type Period } from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Sources: where paying customers came from.
 *
 *  Paid orders and revenue as in Overview (paid_at in the period, whatever
 *  happened afterwards), so the sources add up to Overview's revenue.
 *  Reports' by-source table leaves cancelled orders out, so it can be lower.
 *  Source, medium and campaign come from lib/insights/metrics.ts, the same
 *  SQL Reports uses. New customers: orders that were someone's first paid
 *  order ever.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Sources drawn as their own colour in the daily chart; the rest are "Everything else". */
export const CHART_SOURCES = 5
export const OTHER_KEY = '__other'
export const DIRECT_KEY = DIRECT.toLowerCase()
const MAX_ROWS = 50

const num = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)
const mediumKey = sql`lower(coalesce(${mediumSql}, ''))`
const campaignKey = sql`lower(coalesce(${campaignSql}, ''))`

async function bySource(p: Period, query: InsightsQuery) {
  return db
    .with(ranked)
    .select({
      key: sourceKeySql,
      label: sql<string>`min(${sourceLabelSql})`,
      orders: num(sql`count(*)`),
      revenue: num(sql`sum(${orders.total})`),
      firstOrders: num(sql`count(*) filter (where ${ranked.rank} = 1)`),
    })
    .from(orders)
    .innerJoin(ranked, eq(ranked.id, orders.id))
    .where(paidIn(p, query))
    .groupBy(sourceKeySql)
    .orderBy(desc(sql`sum(${orders.total})`), desc(sql`count(*)`), sourceKeySql)
}

export async function sourceInsights(current: Period, previous: Period, query: InsightsQuery) {
  const day = istDaySql(orders.paidAt)
  const [now, before, campaigns, daily] = await Promise.all([
    bySource(current, query),
    bySource(previous, query),
    db
      .with(ranked)
      .select({
        source: sql<string>`min(${sourceLabelSql})`,
        medium: sql<string | null>`min(${mediumSql})`,
        campaign: sql<string | null>`min(${campaignSql})`,
        orders: num(sql`count(*)`),
        revenue: num(sql`sum(${orders.total})`),
        firstOrders: num(sql`count(*) filter (where ${ranked.rank} = 1)`),
      })
      .from(orders)
      .innerJoin(ranked, eq(ranked.id, orders.id))
      .where(and(paidIn(current, query), or(isNotNull(mediumSql), isNotNull(campaignSql)), ne(sourceKeySql, DIRECT_KEY)))
      .groupBy(sourceKeySql, mediumKey, campaignKey)
      .orderBy(desc(sql`sum(${orders.total})`), desc(sql`count(*)`))
      .limit(MAX_ROWS),
    db
      .select({ day, key: sourceKeySql, orders: num(sql`count(*)`), revenue: num(sql`sum(${orders.total})`) })
      .from(orders)
      .where(paidIn(current, query))
      .groupBy(day, sourceKeySql),
  ])

  const previousByKey = new Map(before.map((r) => [r.key, r]))
  const sources = now.slice(0, MAX_ROWS).map((r) => ({
    ...r,
    averageOrder: averageOf(r.revenue, r.orders),
    previousOrders: previousByKey.get(r.key)?.orders ?? 0,
    previousRevenue: previousByKey.get(r.key)?.revenue ?? 0,
  }))

  // Daily series: the top sources by revenue, then everything else folded together.
  const days = daysOf(current)
  const top = now.slice(0, CHART_SOURCES)
  const rest = now.length > CHART_SOURCES
  const series = [...top.map((r) => ({ key: r.key, label: r.label })), ...(rest ? [{ key: OTHER_KEY, label: 'Everything else' }] : [])].map((s) => ({
    ...s,
    orders: days.map(() => 0),
    revenue: days.map(() => 0),
  }))
  const seriesIndex = new Map(series.map((s, i) => [s.key, i]))
  const dayIndex = new Map(days.map((d, i) => [d, i]))
  for (const row of daily) {
    const i = dayIndex.get(row.day)
    const s = series[seriesIndex.get(row.key) ?? seriesIndex.get(OTHER_KEY) ?? -1]
    if (i === undefined || !s) continue
    s.orders[i] += row.orders
    s.revenue[i] += row.revenue
  }

  const sum = (pick: (r: (typeof now)[number]) => number) => now.reduce((a, r) => a + pick(r), 0)
  return {
    totals: {
      orders: sum((r) => r.orders),
      revenue: sum((r) => r.revenue),
      firstOrders: sum((r) => r.firstOrders),
      sources: now.length,
      knownOrders: sum((r) => (r.key === DIRECT_KEY ? 0 : r.orders)),
      previousOrders: before.reduce((a, r) => a + r.orders, 0),
      previousRevenue: before.reduce((a, r) => a + r.revenue, 0),
    },
    sources,
    campaigns: campaigns.map((c) => ({ ...c, averageOrder: averageOf(c.revenue, c.orders) })),
    daily: { days, series },
  }
}
