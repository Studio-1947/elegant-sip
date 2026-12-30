import { useEffect, useState } from 'react'
import { errorText } from '../adminUi'
import { useFeedback } from '../ui/Feedback'
import { Spinner } from '../ui/controls'
import { insightsApi, type ExceptionSection, type FilterOptions, type InsightsOverview } from './api'
import FilterBar from './FilterBar'
import Overview from './Overview'
import { useInsightsUrl } from './useInsightsUrl'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights: how the shop is doing, from live data aggregated by the API.
 * Loaded on its own (React.lazy in AdminPage), so shoppers never download it.
 * More views (products, customers, sources, geography, carts) join the
 * switcher as they are built.
 * ──────────────────────────────────────────────────────────────────────────── */

export default function InsightsPage({ onOpen }: { onOpen: (section: ExceptionSection, orderStatus?: 'paid' | 'shipped' | 'cancelled') => void }) {
  const { toast } = useFeedback()
  const [state, update] = useInsightsUrl()
  const [options, setOptions] = useState<FilterOptions | null>(null)
  // Tagged with the query it answers, so a slow older response never shows as the current one.
  const [result, setResult] = useState<{ key: string; data: InsightsOverview } | null>(null)
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null)
  const filters = { from: state.from, to: state.to, category: state.category, source: state.source, state: state.state }
  const key = JSON.stringify(filters)

  useEffect(() => {
    insightsApi
      .filters()
      .then(setOptions)
      .catch((cause) => toast({ tone: 'error', text: errorText(cause, 'The filter lists could not be loaded.') }))
  }, [toast])

  useEffect(() => {
    let cancelled = false
    insightsApi
      .overview(JSON.parse(key))
      .then((data) => {
        if (!cancelled) setResult({ key, data })
      })
      .catch((cause) => {
        if (!cancelled) setFailure({ key, text: errorText(cause, 'Insights could not be loaded.') })
      })
    return () => {
      cancelled = true
    }
  }, [key])

  const failed = failure?.key === key ? failure.text : null
  const current = result?.key === key ? result.data : null
  const stale = result && !current ? result.data : null
  const filtered = Boolean(state.category || state.source || state.state)

  return (
    <section aria-labelledby="insights-heading">
      <h2 id="insights-heading" className="sr-only">
        Insights
      </h2>
      <FilterBar state={state} options={options} onChange={update} />
      {failed ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {failed}
        </div>
      ) : current || stale ? (
        <div className={`transition-opacity ${stale ? 'opacity-50' : ''}`} aria-busy={Boolean(stale)}>
          <Overview data={(current ?? stale)!} filtered={filtered} onOpen={onOpen} />
        </div>
      ) : (
        <div className="grid place-items-center py-24 text-[#4a7333]">
          <Spinner className="h-7 w-7" />
        </div>
      )}
    </section>
  )
}
