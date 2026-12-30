import { and, asc, eq, gte, isNotNull, lt, ne, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { productVariants, products } from '../../db/schema.js'
import { orderItems, orders } from '../../db/schema-commerce.js'
import { DAY_MS, lineInCategory, paidIn, type InsightsQuery, type Period } from './metrics.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Products.
 *
 *  Product revenue  sum(order_items.line_total) on paid orders in the period
 *                   that were not cancelled: before order discounts, without
 *                   shipping and GST, so it does not add up to gross revenue.
 *                   The same rule as Reports' top products.
 *  Units, orders    the same lines; orders counts each order once per product
 *  Momentum         units against the equal period before. Under
 *                   MOMENTUM_SMALL_BASE units in either period it is a small
 *                   base, never a percentage.
 *  Days of stock    stock now ÷ (units sold in the last 30 days ÷ 30), from
 *                   every sale whatever the filters, because stock runs down
 *                   from all of them. No recent sales: no estimate.
 *  Pack size        the order line's size, matched without case or spaces
 * ──────────────────────────────────────────────────────────────────────────── */

export const MOMENTUM_SMALL_BASE = 5
/** A change smaller than this either way is steady. */
export const MOMENTUM_BAND = 0.1
export const STOCK_WINDOW_DAYS = 30
export const GONE_CATEGORY = 'No longer in the catalogue'

export type Momentum = 'rising' | 'falling' | 'steady' | 'small-base'

export function momentumOf(now: number, before: number): { momentum: Momentum; changePercent: number | null } {
  if (now < MOMENTUM_SMALL_BASE || before < MOMENTUM_SMALL_BASE) return { momentum: 'small-base', changePercent: null }
  const ratio = (now - before) / before
  const changePercent = Math.round(ratio * 100)
  if (ratio >= MOMENTUM_BAND) return { momentum: 'rising', changePercent }
  if (ratio <= -MOMENTUM_BAND) return { momentum: 'falling', changePercent }
  return { momentum: 'steady', changePercent }
}

/** Whole days the stock lasts at the recent rate; null with no recent sales (or no pack to sell). */
export function daysOfStock(stock: number | null, unitsInWindow: number): number | null {
  if (stock === null || unitsInWindow <= 0) return null
  return Math.floor(stock / (unitsInWindow / STOCK_WINDOW_DAYS))
}

export type ProductState = 'on-sale' | 'coming-soon' | 'archived' | 'gone'

const sizeKey = sql<string>`lower(regexp_replace(btrim(${orderItems.variantSize}), '\\s+', '', 'g'))`
const catalogueSizeKey = sql<string>`lower(regexp_replace(btrim(${productVariants.size}), '\\s+', '', 'g'))`
const num = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)::bigint`.mapWith(Number)

/** Lines that count: paid in the period, order not cancelled, passing the filters. */
const countedLines = (p: Period, query: InsightsQuery) => and(paidIn(p, query), ne(orders.status, 'cancelled'), lineInCategory(query, orderItems.productSlug))

export async function productInsights(current: Period, previous: Period, query: InsightsQuery, now = new Date()) {
  const windowStart = new Date(now.getTime() - STOCK_WINDOW_DAYS * DAY_MS)
  const [byProduct, byProductBefore, bySize, recent, catalogue, totals, packSizes] = await Promise.all([
    db
      .select({
        slug: orderItems.productSlug,
        name: sql<string>`max(${orderItems.productName})`,
        image: sql<string>`max(${orderItems.imageSrc})`,
        units: num(sql`sum(${orderItems.quantity})`),
        revenue: num(sql`sum(${orderItems.lineTotal})`),
        orders: num(sql`count(distinct ${orderItems.orderId})`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(countedLines(current, query))
      .groupBy(orderItems.productSlug),
    db
      .select({ slug: orderItems.productSlug, units: num(sql`sum(${orderItems.quantity})`), revenue: num(sql`sum(${orderItems.lineTotal})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(countedLines(previous, query))
      .groupBy(orderItems.productSlug),
    db
      .select({
        slug: orderItems.productSlug,
        key: sizeKey,
        size: sql<string>`min(btrim(${orderItems.variantSize}))`,
        units: num(sql`sum(${orderItems.quantity})`),
        revenue: num(sql`sum(${orderItems.lineTotal})`),
        orders: num(sql`count(distinct ${orderItems.orderId})`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(countedLines(current, query))
      .groupBy(orderItems.productSlug, sizeKey),
    // Every sale in the stock window, unfiltered.
    db
      .select({ slug: orderItems.productSlug, key: sizeKey, units: num(sql`sum(${orderItems.quantity})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(isNotNull(orders.paidAt), gte(orders.paidAt, windowStart), lt(orders.paidAt, now), ne(orders.status, 'cancelled')))
      .groupBy(orderItems.productSlug, sizeKey),
    db
      .select({
        slug: products.slug,
        name: products.name,
        image: products.imageSrc,
        category: products.category,
        status: products.status,
        archived: sql<boolean>`${products.archivedAt} is not null`,
        key: catalogueSizeKey,
        size: productVariants.size,
        stock: productVariants.stock,
      })
      .from(products)
      .leftJoin(productVariants, eq(productVariants.productId, products.id))
      .where(query.category ? eq(products.category, query.category) : undefined)
      .orderBy(asc(products.name), asc(productVariants.sortOrder)),
    // Orders holding at least one counted line, each once.
    db
      .select({ orders: num(sql`count(distinct ${orders.id})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(countedLines(current, query)),
    db
      .select({
        size: sql<string>`min(btrim(${orderItems.variantSize}))`,
        units: num(sql`sum(${orderItems.quantity})`),
        revenue: num(sql`sum(${orderItems.lineTotal})`),
        orders: num(sql`count(distinct ${orderItems.orderId})`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(countedLines(current, query))
      .groupBy(sizeKey)
      .orderBy(sql`sum(${orderItems.quantity}) desc`),
  ])

  type Variant = { key: string; size: string; units: number; revenue: number; orders: number; stock: number | null; recentUnits: number }
  type Row = {
    slug: string
    name: string
    image: string
    category: string
    state: ProductState
    units: number
    revenue: number
    orders: number
    previousUnits: number
    previousRevenue: number
    variants: Map<string, Variant>
  }
  const rows = new Map<string, Row>()
  const row = (slug: string, seed: Partial<Row> = {}) => {
    let r = rows.get(slug)
    if (!r) {
      r = { slug, name: slug, image: '', category: GONE_CATEGORY, state: 'gone', units: 0, revenue: 0, orders: 0, previousUnits: 0, previousRevenue: 0, variants: new Map(), ...seed }
      rows.set(slug, r)
    }
    return r
  }
  const variant = (r: Row, key: string, size: string) => {
    let v = r.variants.get(key)
    if (!v) {
      v = { key, size, units: 0, revenue: 0, orders: 0, stock: null, recentUnits: 0 }
      r.variants.set(key, v)
    }
    return v
  }

  for (const c of catalogue) {
    const state: ProductState = c.archived ? 'archived' : c.status === 'coming-soon' ? 'coming-soon' : 'on-sale'
    const r = row(c.slug)
    Object.assign(r, { name: c.name, image: c.image, category: c.category, state })
    if (c.key !== null && c.size !== null) variant(r, c.key, c.size).stock = c.stock
  }
  const listed = new Set(rows.keys())
  for (const s of byProduct) {
    // With a category filter only that category's lines are counted, so every sold slug is in `catalogue`.
    const r = row(s.slug, { name: s.name, image: s.image })
    Object.assign(r, { units: s.units, revenue: s.revenue, orders: s.orders })
  }
  for (const s of byProductBefore) if (rows.has(s.slug)) Object.assign(rows.get(s.slug)!, { previousUnits: s.units, previousRevenue: s.revenue })
  for (const s of bySize) Object.assign(variant(row(s.slug), s.key, s.size), { units: s.units, revenue: s.revenue, orders: s.orders })
  for (const s of recent) {
    const r = rows.get(s.slug)
    const v = r?.variants.get(s.key)
    if (v) v.recentUnits = s.units
  }

  const list = [...rows.values()]
    // Catalogue teas not on sale only show when they sold in the period.
    .filter((r) => r.state === 'on-sale' || r.units > 0 || r.previousUnits > 0)
    .map((r) => {
      const variants = [...r.variants.values()]
        .filter((v) => v.stock !== null || v.units > 0)
        .map((v) => ({
          size: v.size,
          units: v.units,
          revenue: v.revenue,
          orders: v.orders,
          stock: v.stock,
          daysLeft: r.state === 'on-sale' ? daysOfStock(v.stock, v.recentUnits) : null,
          soldLast30: v.recentUnits,
        }))
      const sellable = variants.filter((v) => v.stock !== null)
      const stock = r.state === 'gone' || !sellable.length ? null : sellable.reduce((a, v) => a + v.stock!, 0)
      const recentUnits = [...r.variants.values()].reduce((a, v) => a + (v.stock !== null ? v.recentUnits : 0), 0)
      const known = sellable.map((v) => v.daysLeft).filter((d): d is number => d !== null)
      return {
        slug: r.slug,
        name: r.name,
        imageSrc: r.image,
        category: r.category,
        state: r.state,
        inCatalogue: listed.has(r.slug),
        units: r.units,
        revenue: r.revenue,
        orders: r.orders,
        previousUnits: r.previousUnits,
        previousRevenue: r.previousRevenue,
        ...momentumOf(r.units, r.previousUnits),
        stock,
        soldLast30: recentUnits,
        // The pack that runs out first sets the product's figure.
        daysLeft: r.state === 'on-sale' && known.length ? Math.min(...known) : null,
        soldOutPacks: r.state === 'on-sale' ? sellable.filter((v) => v.stock === 0).length : 0,
        variants,
      }
    })
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.name.localeCompare(b.name))

  const revenue = list.reduce((a, p) => a + p.revenue, 0)
  const units = list.reduce((a, p) => a + p.units, 0)

  const categories = new Map<string, { category: string; revenue: number; units: number; products: number }>()
  for (const p of list) {
    if (!p.units) continue
    const c = categories.get(p.category) ?? { category: p.category, revenue: 0, units: 0, products: 0 }
    c.revenue += p.revenue
    c.units += p.units
    c.products += 1
    categories.set(p.category, c)
  }

  return {
    totals: { revenue, units, orders: totals[0].orders, productsSold: list.filter((p) => p.units > 0).length },
    products: list,
    categories: [...categories.values()].sort((a, b) => b.revenue - a.revenue),
    packSizes,
  }
}
