import { useEffect, useState } from 'react'
import { errorText } from '../adminUi'
import { useFeedback } from '../ui/Feedback'
import { Spinner } from '../ui/controls'
import { insightsApi, type FilterOptions, type InsightsCarts, type InsightsFilters, type InsightsCustomers, type OpenTarget, type InsightsGeography, type InsightsOverview, type InsightsProducts, type InsightsSources } from './api'
import FilterBar from './FilterBar'
import Overview from './Overview'
import Products from './Products'
import Customers from './Customers'
import Sources from './Sources'
import Geography from './Geography'
import Carts from './Carts'
import { Segmented } from './ui'
import { useInsightsUrl, type InsightsView } from './useInsightsUrl'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights: how the shop is doing, from live data aggregated by the API.
 * Loaded on its own (React.lazy in AdminPage), so shoppers never download it.
 * Views: overview, products, customers, sources, geography and carts.
 * ──────────────────────────────────────────────────────────────────────────── */

const VIEW_OPTIONS: { value: InsightsView; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'products', label: 'Products' },
  { value: 'customers', label: 'Customers' },
  { value: 'sources', label: 'Sources' },
  { value: 'geography', label: 'Geography' },
  { value: 'carts', label: 'Carts' },
]

type Loaded = { view: 'overview'; data: InsightsOverview } | { view: 'products'; data: InsightsProducts } | { view: 'customers'; data: InsightsCustomers }
  | { view: 'sources'; data: InsightsSources }
  | { view: 'geography'; data: InsightsGeography }
  | { view: 'carts'; data: InsightsCarts }

function load(view: InsightsView, f: InsightsFilters): Promise<Loaded> {
  if (view === 'products') return insightsApi.products(f).then((data) => ({ view, data }))
  if (view === 'customers') return insightsApi.customers(f).then((data) => ({ view, data }))
  if (view === 'sources') return insightsApi.sources(f).then((data) => ({ view, data }))
  if (view === 'geography') return insightsApi.geography(f).then((data) => ({ view, data }))
  if (view === 'carts') return insightsApi.carts(f).then((data) => ({ view, data }))
  return insightsApi.overview(f).then((data) => ({ view, data }))
}

export default function InsightsPage({ onOpen }: { onOpen: (section: OpenTarget, orderStatus?: 'paid' | 'shipped' | 'cancelled') => void }) {
  const { toast } = useFeedback()
  const [state, update] = useInsightsUrl()
  const [options, setOptions] = useState<FilterOptions | null>(null)
  // Tagged with the query it answers, so a slow older response never shows as the current one.
  const [result, setResult] = useState<{ key: string; loaded: Loaded } | null>(null)
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null)
  const filters: InsightsFilters = { from: state.from, to: state.to, category: state.category, source: state.source, state: state.state }
  const key = JSON.stringify([state.view, filters])

  useEffect(() => {
    insightsApi
      .filters()
      .then(setOptions)
      .catch((cause) => toast({ tone: 'error', text: errorText(cause, 'The filter lists could not be loaded.') }))
  }, [toast])

  useEffect(() => {
    let cancelled = false
    const [view, f] = JSON.parse(key) as [InsightsView, InsightsFilters]
    load(view, f)
      .then((loaded) => {
        if (!cancelled) setResult({ key, loaded })
      })
      .catch((cause) => {
        if (!cancelled) setFailure({ key, text: errorText(cause, 'Insights could not be loaded.') })
      })
    return () => {
      cancelled = true
    }
  }, [key])

  const failed = failure?.key === key ? failure.text : null
  const current = result?.key === key ? result.loaded : null
  // While the next answer loads, keep the last one for the same view on screen, dimmed.
  const stale = !current && result?.loaded.view === state.view ? result.loaded : null
  const shown = current ?? stale
  const filtered = Boolean(state.category || state.source || state.state)

  return (
    <section aria-labelledby="insights-heading">
      <h2 id="insights-heading" className="sr-only">
        Insights
      </h2>
      <div className="no-scrollbar -mx-1 mb-4 overflow-x-auto px-1">
        <Segmented label="Insights view" value={state.view} options={VIEW_OPTIONS} onChange={(view) => update({ view })} />
      </div>
      <FilterBar state={state} options={options} onChange={update} />
      {failed ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {failed}
        </div>
      ) : shown ? (
        <div className={`transition-opacity ${stale ? 'opacity-50' : ''}`} aria-busy={Boolean(stale)}>
          {shown.view === 'overview' && <Overview data={shown.data} filters={filters} filtered={filtered} onOpen={onOpen} />}
          {shown.view === 'products' && <Products data={shown.data} filters={filters} onFilter={update} />}
          {shown.view === 'customers' && <Customers data={shown.data} filters={filters} filtered={filtered} />}
          {shown.view === 'sources' && <Sources data={shown.data} filters={filters} onFilter={update} />}
          {shown.view === 'geography' && <Geography data={shown.data} filters={filters} onFilter={update} />}
          {shown.view === 'carts' && <Carts data={shown.data} filtered={filtered} onOpenCarts={() => onOpen('carts')} />}
        </div>
      ) : (
        <div className="grid place-items-center py-24 text-[#4a7333]">
          <Spinner className="h-7 w-7" />
        </div>
      )}
    </section>
  )
}
