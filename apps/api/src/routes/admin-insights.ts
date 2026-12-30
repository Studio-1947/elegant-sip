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
}
