import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { orders } from '../../db/schema-commerce.js'
import { customerKeySql, istDaySql, paidIn, stateSql, type InsightsQuery, type Period } from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Customers.
 *
 *  Customer          lower(btrim(email)), so guest and account orders from
 *                    one address are one customer
 *  First order       a customer's first paid order ever, whatever the period
 *                    or filters. Every later paid order is a repeat order.
 *  New customer      their first paid order falls in the period
 *  Returning         ordered in the period, first paid order before it
 *  Account           an account exists with that email; otherwise a guest
 *  Second order      days from the first paid order to the second, for
 *                    customers whose second order is in the period (and
 *                    passes the filters)
 *
 * Paid orders count as in Overview: paid_at in the period, whatever happened
 * to them afterwards.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Upper bounds (days, exclusive) of the time-to-second-order buckets; the last is open-ended. */
export const SECOND_ORDER_BUCKETS = [7, 14, 28, 56, 91, 182] as const
export const TOP_CUSTOMERS = 25

const num = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)

/** Every paid order with its place in the customer's history. */
export const ranked = db.$with('ranked').as(
  db
    .select({
      id: orders.id,
      key: customerKeySql.as('key'),
      rank: sql<number>`row_number() over (partition by ${customerKeySql} order by ${orders.paidAt}, ${orders.id})`.as('rank'),
      firstPaid: sql<Date>`min(${orders.paidAt}) over (partition by ${customerKeySql})`.as('first_paid'),
      ordersEver: sql<number>`count(*) over (partition by ${customerKeySql})`.as('orders_ever'),
    })
    .from(orders)
    .where(isNotNull(orders.paidAt)),
)

const hasAccount = sql`exists (select 1 from users u where lower(btrim(u.email)) = ${ranked.key})`

/** New, returning, guests and accounts, first and repeat orders, for one period. */
export async function customerMix(p: Period, query: InsightsQuery) {
  const [row] = await db
    .with(ranked)
    .select({
      customers: num(sql`count(distinct ${ranked.key})`),
      newCustomers: num(sql`count(distinct ${ranked.key}) filter (where ${ranked.firstPaid} >= ${p.start.toISOString()}::timestamptz)`),
      accounts: num(sql`count(distinct ${ranked.key}) filter (where ${hasAccount})`),
      orderedAgain: num(sql`count(distinct ${ranked.key}) filter (where ${ranked.rank} > 1)`),
      firstOrders: num(sql`count(*) filter (where ${ranked.rank} = 1)`),
      firstOrderRevenue: num(sql`sum(${orders.total}) filter (where ${ranked.rank} = 1)`),
      repeatOrders: num(sql`count(*) filter (where ${ranked.rank} > 1)`),
      repeatOrderRevenue: num(sql`sum(${orders.total}) filter (where ${ranked.rank} > 1)`),
    })
    .from(orders)
    .innerJoin(ranked, eq(ranked.id, orders.id))
    .where(paidIn(p, query))
  return {
    customers: row.customers,
    newCustomers: row.newCustomers,
    returningCustomers: row.customers - row.newCustomers,
    accounts: row.accounts,
    guests: row.customers - row.accounts,
    orderedAgain: row.orderedAgain,
    firstOrders: row.firstOrders,
    firstOrderRevenue: row.firstOrderRevenue,
    repeatOrders: row.repeatOrders,
    repeatOrderRevenue: row.repeatOrderRevenue,
  }
}

/** How long customers took to come back, for second orders placed in the period. */
export async function secondOrders(p: Period, query: InsightsQuery) {
  const days = sql`extract(epoch from (${orders.paidAt} - ${ranked.firstPaid})) / 86400`
  const bucket = sql.raw(
    `(case ${SECOND_ORDER_BUCKETS.map((b, i) => `when gap < ${b} then ${i}`).join(' ')} else ${SECOND_ORDER_BUCKETS.length} end)`,
  )
  const gaps = db
    .with(ranked)
    .select({ gap: sql<number>`${days}`.as('gap') })
    .from(orders)
    .innerJoin(ranked, eq(ranked.id, orders.id))
    .where(and(paidIn(p, query), eq(ranked.rank, 2)))
    .as('gaps')
  const [rows, [summary]] = await Promise.all([
    db
      .select({ bucket: sql<number>`${bucket}`.mapWith(Number), customers: num(sql`count(*)`) })
      .from(gaps)
      .groupBy(bucket),
    db
      .select({ customers: num(sql`count(*)`), median: sql<number | null>`percentile_cont(0.5) within group (order by gap)`.mapWith((v) => (v === null ? null : Number(v))) })
      .from(gaps),
  ])
  const counts = new Map(rows.map((r) => [r.bucket, r.customers]))
  return {
    customers: summary.customers,
    medianDays: summary.median === null ? null : Math.round(summary.median),
    buckets: [...SECOND_ORDER_BUCKETS, null].map((upToDays, i) => ({ upToDays, customers: counts.get(i) ?? 0 })),
  }
}

/** Hide most of an email: "r•••@gmail.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at < 1) return '•••'
  return `${email[0]}•••${email.slice(at)}`
}

/** Hide all but the last four digits: "•••• 3210". */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  return digits.length < 4 ? '••••' : `•••• ${digits.slice(-4)}`
}

/** The customers who spent most in the period. Contacts are masked unless `showContacts`. */
export async function topCustomers(p: Period, query: InsightsQuery, showContacts: boolean) {
  const rows = await db
    .with(ranked)
    .select({
      key: ranked.key,
      name: sql<string>`(array_agg(${orders.shippingName} order by ${orders.paidAt} desc))[1]`,
      phone: sql<string | null>`(array_agg(${orders.shippingPhone} order by ${orders.paidAt} desc) filter (where ${orders.shippingPhone} is not null))[1]`,
      state: sql<string>`(array_agg(${stateSql} order by ${orders.paidAt} desc))[1]`,
      account: sql<boolean>`bool_or(${hasAccount})`,
      orders: num(sql`count(*)`),
      revenue: num(sql`sum(${orders.total})`),
      ordersEver: num(sql`max(${ranked.ordersEver})`),
      firstOrderDay: sql<string>`min(${istDaySql(sql`${ranked.firstPaid}`)})`,
      lastOrderDay: sql<string>`max(${istDaySql(orders.paidAt)})`,
    })
    .from(orders)
    .innerJoin(ranked, eq(ranked.id, orders.id))
    .where(paidIn(p, query))
    .groupBy(ranked.key)
    .orderBy(desc(sql`sum(${orders.total})`), desc(sql`count(*)`), ranked.key)
    .limit(TOP_CUSTOMERS)
  return rows.map(({ key, phone, ...r }) => ({
    ...r,
    email: showContacts ? key : maskEmail(key),
    phone: showContacts ? phone : maskPhone(phone),
  }))
}
