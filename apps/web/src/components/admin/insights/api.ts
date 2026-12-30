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

const qs = (f: InsightsFilters) => {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) if (v) params.set(k, v)
  return params.toString()
}

export const insightsApi = {
  filters: () => request<FilterOptions>('/v1/admin/insights/filters'),
  overview: (f: InsightsFilters) => request<InsightsOverview>(`/v1/admin/insights/overview?${qs(f)}`),
  products: (f: InsightsFilters) => request<InsightsProducts>(`/v1/admin/insights/products?${qs(f)}`),
}
