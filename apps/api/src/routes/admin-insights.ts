import { asc, desc, isNotNull, sql } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { can, paiseSchema, problemSchema } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { products } from '../db/schema.js'
import { orders } from '../db/schema-commerce.js'
import { activeStaffRole } from '../lib/staff.js'
import { SMALL_SAMPLE, insightsQuerySchema, periods, sourceKeySql, sourceLabelSql, stateSql } from '../lib/insights/metrics.js'
import { dailySeries, demoCartCount, demoOrderCount, exceptions, funnel, headline, isSmallSample } from '../lib/insights/overview.js'
import { MOMENTUM_SMALL_BASE, STOCK_WINDOW_DAYS, productInsights } from '../lib/insights/products.js'
import { getStoreSettings } from '../lib/settings.js'
import { TOP_TEAS, cartInsights } from '../lib/insights/carts.js'
import { TOP_PLACES, geographyInsights } from '../lib/insights/geography.js'
import { CHART_SOURCES, DIRECT_KEY, OTHER_KEY, sourceInsights } from '../lib/insights/sources.js'
import { SECOND_ORDER_BUCKETS, TOP_CUSTOMERS, customerMix, secondOrders, topCustomers } from '../lib/insights/customers.js'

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

const customerMixSchema = z.object({
  customers: z.number().int(),
  newCustomers: z.number().int().describe('First paid order ever falls in the period'),
  returningCustomers: z.number().int().describe('First paid order was before the period'),
  accounts: z.number().int(),
  guests: z.number().int(),
  orderedAgain: z.number().int().describe('Customers with a repeat order in the period'),
  firstOrders: z.number().int(),
  firstOrderRevenue: paiseSchema,
  repeatOrders: z.number().int(),
  repeatOrderRevenue: paiseSchema,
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

  app.get(
    '/admin/insights/customers',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: new and returning customers, time to a second order, top customers',
        description: [
          'A customer is a normalised email, so guest and account orders from one address are one customer. A first order is the first paid order ever; later ones are repeat orders.',
          `Second orders: days from the first paid order to the second, for second orders in the period, bucketed by upper bound in days (${SECOND_ORDER_BUCKETS.join(', ')}, then open).`,
          `Top ${TOP_CUSTOMERS} customers by what they paid in the period. Emails and phones are masked unless the caller may see customer contacts (insights.customerContact).`,
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            current: customerMixSchema,
            previous: customerMixSchema,
            secondOrders: z.object({
              customers: z.number().int(),
              medianDays: z.number().int().nullable(),
              buckets: z.array(z.object({ upToDays: z.number().int().nullable(), customers: z.number().int() })),
            }),
            topCustomers: z.array(
              z.object({
                name: z.string(),
                email: z.string(),
                phone: z.string().nullable(),
                state: z.string(),
                account: z.boolean(),
                orders: z.number().int(),
                revenue: paiseSchema,
                ordersEver: z.number().int(),
                firstOrderDay: z.string(),
                lastOrderDay: z.string(),
              }),
            ),
            meta: metaSchema.extend({ contactsMasked: z.boolean() }),
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const query = request.query
      const { current, previous } = periods(query)
      const role = await activeStaffRole(request.session!.userId)
      const showContacts = can(role, 'insights.customerContact')
      const [now, before, gaps, top, demo] = await Promise.all([
        customerMix(current, query),
        customerMix(previous, query),
        secondOrders(current, query),
        topCustomers(current, query, showContacts),
        demoOrderCount(),
      ])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        current: now,
        previous: before,
        secondOrders: gaps,
        topCustomers: top,
        meta: { demoOrders: demo, smallSample: isSmallSample(now.customers), smallSampleBelow: SMALL_SAMPLE, contactsMasked: !showContacts },
      }
    },
  )

  app.get(
    '/admin/insights/sources',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: orders and revenue by source, medium and campaign',
        description: [
          'Paid orders as in Overview (whatever happened afterwards), so sources add up to Overview revenue. Reports\' by-source table leaves cancelled orders out.',
          `Source: utm source, else the ad clicked, else the referring site, else "${DIRECT_KEY}" (key). firstOrders are orders that were the customer's first paid order ever.`,
          `daily: the top ${CHART_SOURCES} sources by revenue, then \`${OTHER_KEY}\` for the rest.`,
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            totals: z.object({
              orders: z.number().int(),
              revenue: paiseSchema,
              firstOrders: z.number().int(),
              sources: z.number().int(),
              knownOrders: z.number().int().describe('Orders with a source other than direct or unknown'),
              previousOrders: z.number().int(),
              previousRevenue: paiseSchema,
            }),
            sources: z.array(
              z.object({
                key: z.string(),
                label: z.string(),
                orders: z.number().int(),
                revenue: paiseSchema,
                averageOrder: paiseSchema,
                firstOrders: z.number().int(),
                previousOrders: z.number().int(),
                previousRevenue: paiseSchema,
              }),
            ),
            campaigns: z.array(
              z.object({
                source: z.string(),
                medium: z.string().nullable(),
                campaign: z.string().nullable(),
                orders: z.number().int(),
                revenue: paiseSchema,
                averageOrder: paiseSchema,
                firstOrders: z.number().int(),
              }),
            ),
            daily: z.object({
              days: z.array(z.string()),
              series: z.array(z.object({ key: z.string(), label: z.string(), orders: z.array(z.number().int()), revenue: z.array(paiseSchema) })),
            }),
            meta: metaSchema.extend({ directKey: z.string(), otherKey: z.string() }),
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const query = request.query
      const { current, previous } = periods(query)
      const [data, demo] = await Promise.all([sourceInsights(current, previous, query), demoOrderCount()])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        ...data,
        meta: { demoOrders: demo, smallSample: isSmallSample(data.totals.orders), smallSampleBelow: SMALL_SAMPLE, directKey: DIRECT_KEY, otherKey: OTHER_KEY },
      }
    },
  )

  app.get(
    '/admin/insights/geography',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: orders and revenue by state, city and pincode',
        description: [
          'Paid orders as in Overview, by shipping address, so states add up to Overview revenue.',
          'State is the official name matched from what was typed, or "Not given" / "Not recognised". Cities are matched without case or extra spaces and kept apart by state. Pincodes have spaces removed.',
          `Top ${TOP_PLACES} cities and pincodes by revenue.`,
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            totals: z.object({
              orders: z.number().int(),
              revenue: paiseSchema,
              states: z.number().int().describe('Recognised states and union territories with orders'),
              unplacedOrders: z.number().int().describe('Orders whose state was not given or not recognised'),
            }),
            states: z.array(
              z.object({
                state: z.string(),
                orders: z.number().int(),
                revenue: paiseSchema,
                customers: z.number().int(),
                averageOrder: paiseSchema,
                previousOrders: z.number().int(),
                previousRevenue: paiseSchema,
              }),
            ),
            cities: z.array(z.object({ city: z.string(), state: z.string(), orders: z.number().int(), revenue: paiseSchema, customers: z.number().int(), averageOrder: paiseSchema })),
            pincodes: z.array(z.object({ pincode: z.string(), state: z.string(), orders: z.number().int(), revenue: paiseSchema, customers: z.number().int(), averageOrder: paiseSchema, city: z.string() })),
            meta: metaSchema,
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const query = request.query
      const { current, previous } = periods(query)
      const [data, demo] = await Promise.all([geographyInsights(current, previous, query), demoOrderCount()])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        ...data,
        meta: { demoOrders: demo, smallSample: isSmallSample(data.totals.orders), smallSampleBelow: SMALL_SAMPLE },
      }
    },
  )

  app.get(
    '/admin/insights/carts',
    {
      config: { permission: 'insights.view' },
      schema: {
        tags: ['Admin'],
        summary: 'Insights: carts left behind, where in checkout, and which teas',
        description: [
          'Carts with something in them (or that became an order) started in the period, within the 90 days carts are kept; the same carts as the Overview funnel.',
          'Status follows the Carts tab: abandoned after an hour untouched without an order; payment abandoned when it became an order never paid. Value is the cart subtotal at its last sync.',
          `Carts carry no source or address, so the filters do not apply. \`previous\` is null when carts for it are no longer kept. Top ${TOP_TEAS} teas by carts left behind.`,
        ].join('\n'),
        querystring: insightsQuerySchema,
        response: {
          200: z.object({
            period: periodSchema,
            previousPeriod: periodSchema,
            window: z.object({
              keptSince: z.string().describe('India day of the oldest cart still kept'),
              clipped: z.boolean().describe('The period starts before keptSince'),
              beforeKept: z.boolean().describe('The whole period is before keptSince'),
              keptDays: z.number().int(),
              abandonedAfterMinutes: z.number().int(),
            }),
            current: z.object({
              carts: z.number().int(),
              checkout: z.number().int().describe('Reached checkout'),
              ordered: z.number().int().describe('Became an order, paid or not'),
              paid: z.number().int(),
              active: z.number().int().describe('Still in use: touched in the last hour, or awaiting payment'),
              leftBeforeCheckout: z.number().int(),
              leftAtCheckout: z.number().int(),
              leftAtPayment: z.number().int().describe('Became an order that was never paid'),
              leftBehind: z.number().int(),
              leftBehindValue: paiseSchema,
              signedInLeftBehind: z.number().int().describe('Left behind by a signed-in shopper'),
              paidValue: paiseSchema,
              clipped: z.boolean(),
            }),
            previous: z.object({
              carts: z.number().int(),
              checkout: z.number().int().describe('Reached checkout'),
              ordered: z.number().int().describe('Became an order, paid or not'),
              paid: z.number().int(),
              active: z.number().int().describe('Still in use: touched in the last hour, or awaiting payment'),
              leftBeforeCheckout: z.number().int(),
              leftAtCheckout: z.number().int(),
              leftAtPayment: z.number().int().describe('Became an order that was never paid'),
              leftBehind: z.number().int(),
              leftBehindValue: paiseSchema,
              signedInLeftBehind: z.number().int().describe('Left behind by a signed-in shopper'),
              paidValue: paiseSchema,
              clipped: z.boolean(),
            }).nullable(),
            teas: z.array(z.object({ slug: z.string(), name: z.string(), carts: z.number().int(), units: z.number().int(), value: paiseSchema })),
            meta: z.object({ demoCarts: z.number().int(), smallSample: z.boolean(), smallSampleBelow: z.number().int() }),
          }),
          400: problemSchema,
        },
      },
    },
    async (request) => {
      const { current, previous } = periods(request.query)
      const [data, demo] = await Promise.all([cartInsights(current, previous), demoCartCount()])
      const describe = (p: typeof current) => ({ from: p.from, to: p.to, days: p.days })
      return {
        period: describe(current),
        previousPeriod: describe(previous),
        ...data,
        meta: { demoCarts: demo, smallSample: isSmallSample(data.current.carts), smallSampleBelow: SMALL_SAMPLE },
      }
    },
  )
}
