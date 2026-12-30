import { useCallback, useEffect, useState } from 'react'
import { rangeFor } from '../dateRanges'
import type { InsightsFilters } from './api'

/*
 * Insights state lives in the URL, so a view can be bookmarked or sent to a
 * colleague: /admin?section=insights&view=overview&from=…&to=…&category=…
 * Written with replaceState, so changing a filter neither scrolls nor adds a
 * history entry per click.
 */

export const VIEWS = ['overview', 'products', 'customers', 'sources', 'geography', 'carts'] as const
export type InsightsView = (typeof VIEWS)[number]

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The view named in the URL, or the overview. The admin sidebar owns the view. */
export function viewFromUrl(): InsightsView {
  const view = new URLSearchParams(window.location.search).get('view')
  return (VIEWS as readonly string[]).includes(view ?? '') ? (view as InsightsView) : 'overview'
}

function read(): InsightsFilters {
  const q = new URLSearchParams(window.location.search)
  const fallback = rangeFor('30d')
  const from = q.get('from') ?? ''
  const to = q.get('to') ?? ''
  const valid = DAY.test(from) && DAY.test(to) && from <= to
  return {
    from: valid ? from : fallback.from,
    to: valid ? to : fallback.to,
    category: q.get('category') || undefined,
    source: q.get('source') || undefined,
    state: q.get('state') || undefined,
  }
}

function write(s: InsightsFilters, view: InsightsView) {
  const q = new URLSearchParams({ section: 'insights', view, from: s.from, to: s.to })
  if (s.category) q.set('category', s.category)
  if (s.source) q.set('source', s.source)
  if (s.state) q.set('state', s.state)
  window.history.replaceState(null, '', `${window.location.pathname}?${q}`)
}

/** The filters, kept in the URL alongside the view the sidebar chose. */
export function useInsightsUrl(view: InsightsView) {
  const [state, setState] = useState<InsightsFilters>(read)
  useEffect(() => write(state, view), [state, view])
  // Back and forward (or an edited URL) bring the page back in step.
  useEffect(() => {
    const onPop = () => setState(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const update = useCallback((change: Partial<InsightsFilters>) => setState((s) => ({ ...s, ...change })), [])
  return [state, update] as const
}
