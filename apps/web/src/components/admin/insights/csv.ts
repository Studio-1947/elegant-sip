import { downloadCsv } from '../../../lib/adminApi'
import type { CartSummary, CustomerMix, InsightsCarts, InsightsCustomers, InsightsFilters, InsightsGeography, InsightsOverview, InsightsProducts, InsightsSources, ProductInsight } from './api'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights tables as spreadsheets. Each builder turns figures the API already
 * aggregated into one flat table; nothing is added up here. Money is in
 * rupees with two decimals, as in the Reports export. Only staff with
 * data.export see the buttons (CsvButton in ui.tsx).
 * ──────────────────────────────────────────────────────────────────────────── */

export type Cell = string | number | null | undefined

export interface CsvTable {
  /** Short file-name part, such as "states". */
  name: string
  header: string[]
  rows: Cell[][]
}

const rupees = (paise: number) => (paise / 100).toFixed(2)

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** elegant-sip-insights-states-2026-10-01-to-2026-12-29[-black-tea].csv */
export function csvFilename(name: string, f: InsightsFilters): string {
  const extra = [f.category, f.source, f.state].filter(Boolean).map((v) => slug(v!))
  return ['elegant-sip-insights', name, f.from, 'to', f.to, ...extra].filter(Boolean).join('-') + '.csv'
}

export function saveTable(table: CsvTable, f: InsightsFilters): void {
  downloadCsv(csvFilename(table.name, f), table.header, table.rows)
}

/* Overview */

export const dailyTable = (d: InsightsOverview): CsvTable => ({
  name: 'daily',
  header: ['Day', 'Paid orders', 'Revenue (₹)', 'Units', 'Refunds (₹)'],
  rows: d.daily.map((p) => [p.day, p.orders, rupees(p.gross), p.units, rupees(p.refunds)]),
})

/* Products */

const STATUS: Record<ProductInsight['state'], string> = {
  'on-sale': 'On sale',
  'coming-soon': 'Coming soon',
  archived: 'Archived',
  gone: 'No longer in the catalogue',
}

const MOMENTUM: Record<ProductInsight['momentum'], string> = {
  rising: 'Rising',
  falling: 'Falling',
  steady: 'Steady',
  'small-base': 'Small base',
}

/** The teas as listed, in the order and selection on screen. */
export const productsTable = (products: ProductInsight[]): CsvTable => ({
  name: 'teas',
  header: [
    'Tea',
    'Category',
    'Status',
    'Revenue (₹)',
    'Units',
    'Orders',
    'Units, previous period',
    'Revenue, previous period (₹)',
    'Change in units (%)',
    'Momentum',
    'Stock',
    'Sold in last 30 days',
    'Days of stock left',
    'Packs sold out',
  ],
  rows: products.map((p) => [
    p.name,
    p.category,
    STATUS[p.state],
    rupees(p.revenue),
    p.units,
    p.orders,
    p.previousUnits,
    rupees(p.previousRevenue),
    p.changePercent,
    MOMENTUM[p.momentum],
    p.stock,
    p.soldLast30,
    p.daysLeft,
    p.soldOutPacks,
  ]),
})

export const categoriesTable = (d: InsightsProducts): CsvTable => ({
  name: 'categories',
  header: ['Category', 'Revenue (₹)', 'Units', 'Teas'],
  rows: d.categories.map((c) => [c.category, rupees(c.revenue), c.units, c.products]),
})

export const packSizesTable = (d: InsightsProducts): CsvTable => ({
  name: 'pack-sizes',
  header: ['Pack', 'Units', 'Revenue (₹)', 'Orders'],
  rows: d.packSizes.map((s) => [s.size, s.units, rupees(s.revenue), s.orders]),
})

/* Customers */

const MIX: [string, (m: CustomerMix) => Cell][] = [
  ['Customers', (m) => m.customers],
  ['New customers', (m) => m.newCustomers],
  ['Returning customers', (m) => m.returningCustomers],
  ['Customers with an account', (m) => m.accounts],
  ['Guest customers', (m) => m.guests],
  ['Customers who placed a repeat order', (m) => m.orderedAgain],
  ['First orders', (m) => m.firstOrders],
  ['First-order revenue (₹)', (m) => rupees(m.firstOrderRevenue)],
  ['Repeat orders', (m) => m.repeatOrders],
  ['Repeat-order revenue (₹)', (m) => rupees(m.repeatOrderRevenue)],
]

export const customerMixTable = (d: InsightsCustomers): CsvTable => ({
  name: 'new-and-returning',
  header: ['Measure', `This period (${d.period.from} to ${d.period.to})`, `Previous period (${d.previousPeriod.from} to ${d.previousPeriod.to})`],
  rows: MIX.map(([label, read]) => [label, read(d.current), read(d.previous)]),
})

export const secondOrdersTable = (d: InsightsCustomers, labels: Record<string, string>): CsvTable => ({
  name: 'time-to-second-order',
  header: ['Second order came', 'Customers'],
  rows: d.secondOrders.buckets.map((b) => [labels[String(b.upToDays)], b.customers]),
})

/** Contacts arrive from the API as they are shown: masked for roles that may not see them. */
export const topCustomersTable = (d: InsightsCustomers): CsvTable => ({
  name: 'top-customers',
  header: ['Customer', 'Email', 'Phone', 'State', 'Checked out', 'Orders', 'Paid (₹)', 'Orders ever', 'First order', 'Last order'],
  rows: d.topCustomers.map((c) => [c.name, c.email, c.phone, c.state, c.account ? 'With an account' : 'As a guest', c.orders, rupees(c.revenue), c.ordersEver, c.firstOrderDay, c.lastOrderDay]),
})

/* Sources */

export const sourcesTable = (d: InsightsSources): CsvTable => ({
  name: 'sources',
  header: ['Source', 'Orders', 'Revenue (₹)', 'Average order (₹)', 'New customers', 'Orders, previous period', 'Revenue, previous period (₹)'],
  rows: d.sources.map((s) => [s.label, s.orders, rupees(s.revenue), rupees(s.averageOrder), s.firstOrders, s.previousOrders, rupees(s.previousRevenue)]),
})

export const campaignsTable = (d: InsightsSources): CsvTable => ({
  name: 'campaigns',
  header: ['Source', 'Medium', 'Campaign', 'Orders', 'Revenue (₹)', 'Average order (₹)', 'New customers'],
  rows: d.campaigns.map((c) => [c.source, c.medium, c.campaign, c.orders, rupees(c.revenue), rupees(c.averageOrder), c.firstOrders]),
})

/** One row per day and source, so it pivots cleanly in a spreadsheet. */
export const dailySourcesTable = (d: InsightsSources): CsvTable => ({
  name: 'daily-by-source',
  header: ['Day', 'Source', 'Orders', 'Revenue (₹)'],
  rows: d.daily.days.flatMap((day, i) => d.daily.series.map((s) => [day, s.label, s.orders[i], rupees(s.revenue[i])])),
})

/* Geography */

export const statesTable = (d: InsightsGeography): CsvTable => ({
  name: 'states',
  header: ['State', 'Orders', 'Revenue (₹)', 'Customers', 'Average order (₹)', 'Orders, previous period', 'Revenue, previous period (₹)'],
  rows: d.states.map((s) => [s.state, s.orders, rupees(s.revenue), s.customers, rupees(s.averageOrder), s.previousOrders, rupees(s.previousRevenue)]),
})

export const citiesTable = (d: InsightsGeography): CsvTable => ({
  name: 'cities',
  header: ['City', 'State', 'Orders', 'Revenue (₹)', 'Customers', 'Average order (₹)'],
  rows: d.cities.map((c) => [c.city, c.state, c.orders, rupees(c.revenue), c.customers, rupees(c.averageOrder)]),
})

export const pincodesTable = (d: InsightsGeography): CsvTable => ({
  name: 'pincodes',
  header: ['Pincode', 'City', 'State', 'Orders', 'Revenue (₹)', 'Customers', 'Average order (₹)'],
  rows: d.pincodes.map((p) => [p.pincode, p.city, p.state, p.orders, rupees(p.revenue), p.customers, rupees(p.averageOrder)]),
})

/* Carts */

const STAGES: [string, (s: CartSummary) => Cell][] = [
  ['Carts started', (s) => s.carts],
  ['Reached checkout', (s) => s.checkout],
  ['Placed an order', (s) => s.ordered],
  ['Paid', (s) => s.paid],
  ['Still active', (s) => s.active],
  ['Left before checkout', (s) => s.leftBeforeCheckout],
  ['Left at checkout', (s) => s.leftAtCheckout],
  ['Left at payment', (s) => s.leftAtPayment],
  ['Left behind', (s) => s.leftBehind],
  ['Left behind by signed-in shoppers', (s) => s.signedInLeftBehind],
  ['Value left behind (₹)', (s) => rupees(s.leftBehindValue)],
  ['Value paid for (₹)', (s) => rupees(s.paidValue)],
]

/** The previous period is blank when it falls outside the cart history kept. */
export const cartStagesTable = (d: InsightsCarts): CsvTable => ({
  name: 'cart-stages',
  header: ['Measure', `This period (${d.period.from} to ${d.period.to})`, `Previous period (${d.previousPeriod.from} to ${d.previousPeriod.to})`],
  rows: STAGES.map(([label, read]) => [label, read(d.current), d.previous ? read(d.previous) : '']),
})

export const teasLeftBehindTable = (d: InsightsCarts): CsvTable => ({
  name: 'teas-left-behind',
  header: ['Tea', 'Carts', 'Units', 'Value (₹)'],
  rows: d.teas.map((t) => [t.name, t.carts, t.units, rupees(t.value)]),
})
