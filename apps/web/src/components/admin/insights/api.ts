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

const qs = (f: InsightsFilters) => {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) if (v) params.set(k, v)
  return params.toString()
}

export const insightsApi = {
  filters: () => request<FilterOptions>('/v1/admin/insights/filters'),
  overview: (f: InsightsFilters) => request<InsightsOverview>(`/v1/admin/insights/overview?${qs(f)}`),
}
