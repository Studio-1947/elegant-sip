import { beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useInsightsUrl } from './useInsightsUrl'

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/admin?section=insights')
})

describe('useInsightsUrl', () => {
  it('keeps the dates and filters after leaving Insights and coming back', () => {
    const first = renderHook(() => useInsightsUrl('overview'))
    act(() => first.result.current[1]({ from: '2026-01-01', to: '2026-01-31', state: 'kerala' }))
    first.unmount()

    // Orders rewrites the URL without Insights' query.
    window.history.replaceState(null, '', '/admin?section=orders')
    window.history.replaceState(null, '', '/admin?section=insights')

    const back = renderHook(() => useInsightsUrl('products'))
    expect(back.result.current[0]).toMatchObject({ from: '2026-01-01', to: '2026-01-31', state: 'kerala' })
    expect(window.location.search).toContain('view=products')
    expect(window.location.search).toContain('from=2026-01-01')
  })

  it('lets a link with its own dates win over the saved ones', () => {
    window.sessionStorage.setItem('elegantsip:insights-filters', 'from=2026-01-01&to=2026-01-31&state=kerala')
    window.history.replaceState(null, '', '/admin?section=insights&from=2026-03-01&to=2026-03-31')

    const { result } = renderHook(() => useInsightsUrl('overview'))
    expect(result.current[0]).toMatchObject({ from: '2026-03-01', to: '2026-03-31' })
    expect(result.current[0].state).toBeUndefined()
  })
})
