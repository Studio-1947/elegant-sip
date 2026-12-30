import { today } from '../../lib/adminApi'

/* Period presets shared by Reports and Insights. India days, today included. */

export type Preset = 'today' | '7d' | '30d' | 'month' | 'last-month' | 'fy' | 'custom'
export type Range = { from: string; to: string }

export const PRESETS: { value: Exclude<Preset, 'custom'>; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'fy', label: 'This financial year' },
]

const pad = (n: number) => String(n).padStart(2, '0')
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function rangeFor(preset: Exclude<Preset, 'custom'>): Range {
  const now = today()
  const [y, m] = now.split('-').map(Number)
  switch (preset) {
    case 'today':
      return { from: now, to: now }
    case '7d':
      return { from: today(-6), to: now }
    case '30d':
      return { from: today(-29), to: now }
    case 'month':
      return { from: `${y}-${pad(m)}-01`, to: now }
    case 'last-month': {
      const [ly, lm] = m === 1 ? [y - 1, 12] : [y, m - 1]
      return { from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(lastDayOf(ly, lm))}` }
    }
    case 'fy':
      // Indian financial year: 1 April to 31 March. Up to today, so never more than 366 days.
      return { from: `${m >= 4 ? y : y - 1}-04-01`, to: now }
  }
}

/** The preset a range matches, or custom. */
export function presetOf(range: Range): Preset {
  return PRESETS.find((p) => {
    const r = rangeFor(p.value)
    return r.from === range.from && r.to === range.to
  })?.value ?? 'custom'
}
