import { asc, desc, isNotNull, sql } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { can, paiseSchema, problemSchema } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { products } from '../db/schema.js'
import { orders } from '../db/schema-commerce.js'
import { activeStaffRole } from '../lib/staff.js'
import { SMALL_SAMPLE, insightsQuerySchema, periods, sourceKeySql, sourceLabelSql, stateSql } from '../lib/insights/metrics.js'
import { dailySeries, demoOrderCount, exceptions, funnel, headline, isSmallSample } from '../lib/insights/overview.js'
import { MOMENTUM_SMALL_BASE, STOCK_WINDOW_DAYS, productInsights } from '../lib/insights/products.js'
import { getStoreSettings } from '../lib/settings.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Admin Insights. Every figure is aggregated here in SQL; no order rows go
 * to the browser. Definitions live in lib/insights/metrics.ts.
 * ──────────────────────────────────────────────────────────────────────────── */

const periodSchema = z.object({ from: z.string(), to: z.string(), days: z.number().int() })

const headlineSchema = z.object({
  orders: z.number().int(),
  gross: paiseSchema,
  units: z.number().int(),
  refunds: paiseSchema,
  net: paiseSchema,
  averageOrder: paiseSchema,
  cancelledAfterPayment: z.number().int(),
})

const metaSchema = z.object({
  /** Orders from the local demo seed exist in this database. */
  demoOrders: z.number().int(),
  /** Paid orders in the period are fewer than `smallSampleBelow` (but not zero). */
  smallSample: z.boolean(),
  smallSampleBelow: z.number().int(),
})

const productVariantSchema = z.object({
  size: z.string(),
  units: z.number().int(),
  revenue: paiseSchema,
  orders: z.number().int(),
  stock: z.number().int().nullable().describe('Null when the pack is no longer in the catalogue'),
  daysLeft: z.number().int().nullable().describe('Null without sales in the stock window, or when not on sale'),
  soldLast30: z.number().int(),
})

const productRowSchema = z.object({
  slug: z.string(),
  name: z.string(),
  imageSrc: z.string(),
  category: z.string(),
  state: z.enum(['on-sale', 'coming-soon', 'archived', 'gone']),
  inCatalogue: z.boolean(),
  units: z.number().int(),
  revenue: paiseSchema,
  orders: z.number().int(),
  previousUnits: z.number().int(),
  previousRevenue: paiseSchema,
  momentum: z.enum(['rising', 'falling', 'steady', 'small-base']),
  changePercent: z.number().int().nullable(),
  stock: z.number().int().nullable(),
  soldLast30: z.number().int(),
  daysLeft: z.number().int().nullable().describe('Days until the first pack runs out at the last 30 days\' rate'),
  soldOutPacks: z.number().int(),
  variants: z.array(productVariantSchema),
})

export const adminInsightRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/admin/insights/filters',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: values for the category, source and state filters',
        description: 'Categories from the catalogue; sources and states seen on paid orders in the last year.',
        response: { 200: z.object({ categories: z.array(z.string()), sources: z.array(z.object({ key: z.string(), label: z.string(), orders: z.number().int() })), states: z.array(z.string()) }) },
      },
    },
    async () => {
      const lastYear = sql`${orders.paidAt} > now() - interval '366 days'`
      const [categories, sources, states] = await Promise.all([
        db.selectDistinct({ category: products.category }).from(products).orderBy(asc(products.category)),
        db
          .select({ key: sourceKeySql, label: sql<string>`min(${sourceLabelSql})`, orders: sql<number>`count(*)::int` })
          .from(orders)
          .where(sql`${isNotNull(orders.paidAt)} and ${lastYear}`)
          .groupBy(sourceKeySql)
          .orderBy(desc(sql`count(*)`))
          .limit(50),
        db.selectDistinct({ state: stateSql }).from(orders).where(sql`${isNotNull(orders.paidAt)} and ${lastYear}`).orderBy(asc(stateSql)),
      ])
      return { categories: categories.map((c) => c.category), sources, states: states.map((s) => s.state) }
    },
  )

  app.get(
    '/admin/insights/overview',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: headline figures, trend, funnel and exceptions',
        description: [
          'Defaults to the last 30 India days. At most 366 days. `previous` is the equal period just before.',
          'Without filters, `current` matches GET /admin/reports/sales for the same days. With a category filter, orders containing that category are counted and units count only its lines.',
          'The funnel counts carts started in the period within the 90 days carts are kept; filters do not apply to it. `exceptions` are current, whatever the period.',
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            current: headlineSchema,
            previous: headlineSchema,
            daily: z.array(z.object({ day: z.string(), orders: z.number().int(), gross: paiseSchema, units: z.number().int(), refunds: paiseSchema })),
            previousDaily: z.array(z.object({ day: z.string(), orders: z.number().int(), gross: paiseSchema, units: z.number().int(), refunds: paiseSchema })),
            funnel: z.object({
              carts: z.number().int(),
              checkout: z.number().int(),
              ordered: z.number().int(),
              paid: z.number().int(),
              delivered: z.number().int(),
              abandoned: z.number().int(),
              clipped: z.boolean().describe('The period starts before the oldest cart still kept'),
              keptDays: z.number().int(),
            }),
            exceptions: z.array(
              z.object({
                key: z.string(),
                label: z.string(),
                count: z.number().int(),
                section: z.enum(['orders', 'returns', 'inventory', 'settings']),
                orderStatus: z.enum(['paid', 'shipped', 'cancelled']).optional(),
              }),
            ),
            meta: metaSchema,
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const query = request.query
      const { current, previous } = periods(query)
      const role = await activeStaffRole(request.session!.userId)
      const [now, before, daily, previousDaily, cartFunnel, todo, demo] = await Promise.all([
        headline(current, query),
        headline(previous, query),
        dailySeries(current, query),
        dailySeries(previous, query),
        funnel(current),
        exceptions({ includeOutbox: can(role, 'outbox.manage') }),
        demoOrderCount(),
      ])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        current: now,
        previous: before,
        daily,
        previousDaily,
        funnel: cartFunnel,
        exceptions: todo,
        meta: { demoOrders: demo, smallSample: isSmallSample(now.orders), smallSampleBelow: SMALL_SAMPLE },
      }
    },
  )

  app.get(
    '/admin/insights/products',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: sales by tea and pack, momentum and stock cover',
        description: [
          'Product revenue is the sum of order lines on paid orders that were not cancelled: before order discounts, without shipping and GST. It matches the top products in GET /admin/reports/sales, not gross revenue.',
          `Momentum compares units with the equal period before; under ${MOMENTUM_SMALL_BASE} units in either period it is \`small-base\`.`,
          `Days left use every sale in the last ${STOCK_WINDOW_DAYS} days, whatever the filters. Teas on sale are listed even without sales; others only when they sold.`,
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            totals: z.object({ revenue: paiseSchema, units: z.number().int(), orders: z.number().int(), productsSold: z.number().int() }),
            products: z.array(productRowSchema),
            categories: z.array(z.object({ category: z.string(), revenue: paiseSchema, units: z.number().int(), products: z.number().int() })),
            packSizes: z.array(z.object({ size: z.string(), units: z.number().int(), revenue: paiseSchema, orders: z.number().int() })),
            meta: metaSchema.extend({ momentumSmallBase: z.number().int(), stockWindowDays: z.number().int(), lowStockThreshold: z.number().int() }),
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const query = request.query
      const { current, previous } = periods(query)
      const [data, demo, settings] = await Promise.all([productInsights(current, previous, query), demoOrderCount(), getStoreSettings()])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        ...data,
        meta: {
          demoOrders: demo,
          smallSample: isSmallSample(data.totals.orders),
          smallSampleBelow: SMALL_SAMPLE,
          momentumSmallBase: MOMENTUM_SMALL_BASE,
          stockWindowDays: STOCK_WINDOW_DAYS,
          lowStockThreshold: settings.lowStockThreshold,
        },
      }
    },
  )
}
