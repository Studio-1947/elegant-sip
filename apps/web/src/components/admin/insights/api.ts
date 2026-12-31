import { request } from '../../../lib/api'

/* Insights API types and calls. Lives in the Insights chunk, so shoppers never download it. */

export interface InsightsFilters {
  from: string
  to: string
  category?: string
  source?: string
  state?: string
}

export interface Headline {
  orders: number
  gross: number
  units: number
  refunds: number
  net: number
  averageOrder: number
  cancelledAfterPayment: number
}

export interface DayPoint {
  day: string
  orders: number
  gross: number
  units: number
  refunds: number
}

export type ExceptionSection = 'orders' | 'returns' | 'inventory' | 'settings'

export interface InsightsOverview {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  current: Headline
  previous: Headline
  daily: DayPoint[]
  previousDaily: DayPoint[]
  funnel: { carts: number; checkout: number; ordered: number; paid: number; delivered: number; abandoned: number; clipped: boolean; keptDays: number }
  exceptions: { key: string; label: string; count: number; section: ExceptionSection; orderStatus?: 'paid' | 'shipped' | 'cancelled' }[]
  meta: { demoOrders: number; smallSample: boolean; smallSampleBelow: number }
}

export interface FilterOptions {
  categories: string[]
  sources: { key: string; label: string; orders: number }[]
  states: string[]
}

export type Momentum = 'rising' | 'falling' | 'steady' | 'small-base'

export interface ProductVariantInsight {
  size: string
  units: number
  revenue: number
  orders: number
  stock: number | null
  daysLeft: number | null
  soldLast30: number
}

export interface ProductInsight {
  slug: string
  name: string
  imageSrc: string
  category: string
  state: 'on-sale' | 'coming-soon' | 'archived' | 'gone'
  inCatalogue: boolean
  units: number
  revenue: number
  orders: number
  previousUnits: number
  previousRevenue: number
  momentum: Momentum
  changePercent: number | null
  stock: number | null
  soldLast30: number
  daysLeft: number | null
  soldOutPacks: number
  variants: ProductVariantInsight[]
}

export interface InsightsProducts {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  totals: { revenue: number; units: number; orders: number; productsSold: number }
  products: ProductInsight[]
  categories: { category: string; revenue: number; units: number; products: number }[]
  packSizes: { size: string; units: number; revenue: number; orders: number }[]
  meta: { demoOrders: number; smallSample: boolean; smallSampleBelow: number; momentumSmallBase: number; stockWindowDays: number; lowStockThreshold: number }
}

export interface CustomerMix {
  customers: number
  newCustomers: number
  returningCustomers: number
  accounts: number
  guests: number
  orderedAgain: number
  firstOrders: number
  firstOrderRevenue: number
  repeatOrders: number
  repeatOrderRevenue: number
}

export interface TopCustomer {
  name: string
  email: string
  phone: string | null
  state: string
  account: boolean
  orders: number
  revenue: number
  ordersEver: number
  firstOrderDay: string
  lastOrderDay: string
}

export interface InsightsCustomers {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  current: CustomerMix
  previous: CustomerMix
  secondOrders: { customers: number; medianDays: number | null; buckets: { upToDays: number | null; customers: number }[] }
  topCustomers: TopCustomer[]
  meta: { demoOrders: number; smallSample: boolean; smallSampleBelow: number; contactsMasked: boolean }
}

export interface SourceRow {
  key: string
  label: string
  orders: number
  revenue: number
  averageOrder: number
  firstOrders: number
  previousOrders: number
  previousRevenue: number
}

export interface InsightsSources {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  totals: { orders: number; revenue: number; firstOrders: number; sources: number; knownOrders: number; previousOrders: number; previousRevenue: number }
  sources: SourceRow[]
  campaigns: { source: string; medium: string | null; campaign: string | null; orders: number; revenue: number; averageOrder: number; firstOrders: number }[]
  daily: { days: string[]; series: { key: string; label: string; orders: number[]; revenue: number[] }[] }
  meta: { demoOrders: number; smallSample: boolean; smallSampleBelow: number; directKey: string; otherKey: string }
}

export interface PlaceRow {
  state: string
  orders: number
  revenue: number
  customers: number
  averageOrder: number
}

export interface InsightsGeography {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  totals: { orders: number; revenue: number; states: number; unplacedOrders: number }
  states: (PlaceRow & { previousOrders: number; previousRevenue: number })[]
  cities: (PlaceRow & { city: string })[]
  pincodes: (PlaceRow & { pincode: string; city: string })[]
  meta: { demoOrders: number; smallSample: boolean; smallSampleBelow: number }
}

export interface CartSummary {
  carts: number
  checkout: number
  ordered: number
  paid: number
  active: number
  leftBeforeCheckout: number
  leftAtCheckout: number
  leftAtPayment: number
  leftBehind: number
  leftBehindValue: number
  signedInLeftBehind: number
  paidValue: number
  clipped: boolean
}

export interface InsightsCarts {
  period: { from: string; to: string; days: number }
  previousPeriod: { from: string; to: string; days: number }
  window: { keptSince: string; clipped: boolean; beforeKept: boolean; keptDays: number; abandonedAfterMinutes: number }
  current: CartSummary
  previous: CartSummary | null
  teas: { slug: string; name: string; carts: number; units: number; value: number }[]
  meta: { demoCarts: number; smallSample: boolean; smallSampleBelow: number }
}

/** Admin sections Insights can send staff to. */
export type OpenTarget = ExceptionSection | 'carts'

const qs = (f: InsightsFilters) => {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) if (v) params.set(k, v)
  return params.toString()
}

export const insightsApi = {
  filters: () => request<FilterOptions>('/v1/admin/insights/filters'),
  overview: (f: InsightsFilters) => request<InsightsOverview>(`/v1/admin/insights/overview?${qs(f)}`),
  products: (f: InsightsFilters) => request<InsightsProducts>(`/v1/admin/insights/products?${qs(f)}`),
  customers: (f: InsightsFilters) => request<InsightsCustomers>(`/v1/admin/insights/customers?${qs(f)}`),
  sources: (f: InsightsFilters) => request<InsightsSources>(`/v1/admin/insights/sources?${qs(f)}`),
  geography: (f: InsightsFilters) => request<InsightsGeography>(`/v1/admin/insights/geography?${qs(f)}`),
  carts: (f: InsightsFilters) => request<InsightsCarts>(`/v1/admin/insights/carts?${qs(f)}`),
}
