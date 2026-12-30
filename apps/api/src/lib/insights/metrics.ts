import { and, gte, isNotNull, lt, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { STATE_ALIASES } from '@elegantsip/shared'
import { orders } from '../../db/schema-commerce.js'
import { ApiError } from '../problem.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights: every metric defined once.
 *
 * All money is integer paise. All days are India days (Asia/Kolkata). The
 * definitions agree with the sales report (/admin/reports/sales) wherever the
 * two overlap; the Overview footnote explains the rest.
 *
 *  Paid order       paid_at in the period, whatever happened to it afterwards
 *  Revenue (gross)  sum(orders.total) of paid orders: after discounts,
 *                   including shipping and GST
 *  Refunds          sum(refunds.amount), status processed, by processed_at
 *  Net revenue      gross − refunds, floored at 0
 *  Average order    gross ÷ paid orders
 *  Units            sum(order_items.quantity) on paid orders (only the chosen
 *                   category's lines when a category filter is on)
 *  Cancelled after  paid orders since cancelled (`cancelled`, or `refunded`
 *  payment          with cancelled_at)
 *  Customer         lower(btrim(email)): a guest and an account with the same
 *                   address are one customer
 *  Source           utm source, else the ad clicked (meta → facebook,
 *                   google), else the referring site, else "Direct or unknown"
 *  State            the shipping state matched to its official name; anything
 *                   else is "Not recognised", blank is "Not given"
 * ──────────────────────────────────────────────────────────────────────────── */

export const TIME_ZONE = 'Asia/Kolkata'
export const DAY_MS = 24 * 60 * 60 * 1000
/** Fewer paid orders than this and the page says the sample is too small to read much into. */
export const SMALL_SAMPLE = 20
export const DIRECT = 'Direct or unknown'
export const STATE_NOT_GIVEN = 'Not given'
export const STATE_UNKNOWN = 'Not recognised'

/** A constant as an SQL literal. Grouping expressions must not carry bind
 *  parameters: the SELECT and GROUP BY copies would get different numbers and
 *  Postgres would refuse them. Only ever used on constants in this file. */
const literal = (s: string) => sql.raw(`'${s.replace(/'/g, "''")}'`)

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

/** The query every Insights endpoint takes. */
export const insightsQuerySchema = z.object({
  from: daySchema.optional(),
  to: daySchema.optional(),
  category: z.string().trim().min(1).max(80).optional(),
  source: z.string().trim().min(1).max(120).optional(),
  state: z.string().trim().min(1).max(80).optional(),
})
export type InsightsQuery = z.infer<typeof insightsQuerySchema>

export interface Period {
  from: string
  to: string
  start: Date
  end: Date
  days: number
}

/** India calendar day of an instant, as YYYY-MM-DD. */
export const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)
export const dayStart = (day: string) => new Date(`${day}T00:00:00+05:30`)

/** The chosen period (default: the last 30 India days, today included) and the equal period before it. */
export function periods(query: InsightsQuery, now = new Date()): { current: Period; previous: Period } {
  const to = query.to ?? istDay(now)
  const from = query.from ?? istDay(new Date(dayStart(to).getTime() - 29 * DAY_MS))
  const start = dayStart(from)
  const end = new Date(dayStart(to).getTime() + DAY_MS)
  if (end <= start) throw ApiError.badRequest('The start day must be on or before the end day.')
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS)
  if (days > 366) throw ApiError.badRequest('Choose a period of at most a year.')
  const prevStart = new Date(start.getTime() - days * DAY_MS)
  return {
    current: { from, to, start, end, days },
    previous: { from: istDay(prevStart), to: istDay(new Date(start.getTime() - DAY_MS)), start: prevStart, end: start, days },
  }
}

/** Every India day of a period, in order. */
export function daysOf(p: Period): string[] {
  const out: string[] = []
  for (let t = p.start.getTime(); t < p.end.getTime(); t += DAY_MS) out.push(istDay(new Date(t)))
  return out
}

/** India day of a timestamp column, as text. */
export const istDaySql = (column: SQL | typeof orders.paidAt) => sql<string>`to_char((${column} at time zone ${literal(TIME_ZONE)})::date, 'YYYY-MM-DD')`

/* ── Source ──────────────────────────────────────────────────────────────── */

const attr = (key: string) => sql`nullif(btrim(${orders.attribution}->>${literal(key)}), '')`

/** Where the customer came from, as recorded (display case kept). */
export const sourceLabelSql = sql<string>`coalesce(
  ${attr('source')},
  case ${orders.attribution}->>'click' when 'meta' then 'facebook' when 'google' then 'google' end,
  ${attr('referrer')},
  ${literal(DIRECT)}
)`
/** The same, lowercased: what sources are grouped and filtered by. */
export const sourceKeySql = sql<string>`lower(${sourceLabelSql})`
export const mediumSql = sql<string | null>`coalesce(
  ${attr('medium')},
  case when ${orders.attribution}->>'click' is not null then 'paid'
       when ${attr('referrer')} is not null and ${attr('source')} is null then 'referral' end
)`
export const campaignSql = sql<string | null>`${attr('campaign')}`

/* ── Customer ──────────────────────────────────────────────────────────── */

/** Who placed an order. Matches the orders_email_normalised_idx expression, so lookups use it. */
export const customerKeySql = sql<string>`lower(btrim(${orders.email}))`

/* ── State ───────────────────────────────────────────────────────────────── */

/* Built once from constants in packages/shared, never from input. */
const STATE_CASE = Object.entries(STATE_ALIASES)
  .map(([alias, name]) => `when '${alias.replace(/'/g, "''")}' then '${name.replace(/'/g, "''")}'`)
  .join(' ')

/** The shipping state's official name, "Not given" or "Not recognised". */
export const stateSql = sql<string>`(case
  when coalesce(btrim(${orders.shippingState}), '') = '' then ${literal(STATE_NOT_GIVEN)}
  else case regexp_replace(lower(btrim(${orders.shippingState})), '\\s+', ' ', 'g') ${sql.raw(STATE_CASE)} else ${literal(STATE_UNKNOWN)} end
end)`

/* ── Filters ─────────────────────────────────────────────────────────────── */

/** An order line's category: the product's current category (lines do not keep one). Null when the product is gone. */
export const lineCategorySql = (productSlugColumn: SQL | unknown) =>
  sql<string | null>`(select p.category from products p where p.slug = ${productSlugColumn})`

/** The non-date filters, applied to `orders`. */
export function orderFilters(query: InsightsQuery): SQL[] {
  const where: SQL[] = []
  if (query.source) where.push(sql`${sourceKeySql} = ${query.source.toLowerCase()}`)
  if (query.state) where.push(sql`${stateSql} = ${query.state}`)
  if (query.category) {
    where.push(sql`exists (
      select 1 from order_items oi join products p on p.slug = oi.product_slug
      where oi.order_id = ${orders.id} and p.category = ${query.category}
    )`)
  }
  return where
}

/** Paid orders in a period that pass the filters. */
export const paidIn = (p: Period, query: InsightsQuery): SQL =>
  and(isNotNull(orders.paidAt), gte(orders.paidAt, p.start), lt(orders.paidAt, p.end), ...orderFilters(query))!

/** A line counts toward product metrics: every line, or only the chosen category's. */
export const lineInCategory = (query: InsightsQuery, productSlugColumn: unknown): SQL =>
  query.category ? sql`${lineCategorySql(productSlugColumn)} = ${query.category}` : sql`true`

/** Average order value in whole paise, 0 with no orders. */
export const averageOf = (gross: number, count: number) => (count ? Math.round(gross / count) : 0)
