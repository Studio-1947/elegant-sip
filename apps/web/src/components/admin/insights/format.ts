import { formatINR } from '../../../lib/currency'

/* Number formatting and period-over-period change for Insights. */

export { formatINR }

const lakh = 100_000
const crore = 10_000_000

/** Short rupees for chart axes and tiles: ₹950, ₹12.4k, ₹3.2L, ₹1.1Cr. Input in paise. */
export function shortINR(paise: number): string {
  const r = paise / 100
  if (Math.abs(r) >= crore) return `₹${(r / crore).toFixed(1).replace(/\.0$/, '')}Cr`
  if (Math.abs(r) >= lakh) return `₹${(r / lakh).toFixed(1).replace(/\.0$/, '')}L`
  if (Math.abs(r) >= 1000) return `₹${(r / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `₹${Math.round(r)}`
}

export const count = (n: number) => n.toLocaleString('en-IN')

export type Change =
  | { kind: 'none' }
  | { kind: 'new' }
  | { kind: 'flat' }
  | { kind: 'up' | 'down'; percent: number }

/** Below this many in the previous period, a percentage says more about chance than the shop. */
const SMALL_BASE = 5
/** Moves smaller than this read as flat, so noise never reads as a decline. */
const DEAD_BAND = 0.02

/**
 * Change against the previous period. `base` is the count that the figure
 * rests on (orders for money, the figure itself for counts).
 */
export function change(now: number, before: number, base = before): Change {
  if (now === 0 && before === 0) return { kind: 'none' }
  if (before === 0) return { kind: 'new' }
  if (base < SMALL_BASE) return { kind: 'none' }
  const ratio = (now - before) / before
  if (Math.abs(ratio) < DEAD_BAND) return { kind: 'flat' }
  return { kind: ratio > 0 ? 'up' : 'down', percent: Math.round(Math.abs(ratio) * 100) }
}

/** "12 Dec" from YYYY-MM-DD. */
export function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** "12 Dec", or "12 Dec 2025" when the year differs from `year` (YYYY). */
export function dayInYear(day: string, year: string): string {
  return day.slice(0, 4) === year ? shortDay(day) : `${shortDay(day)} ${day.slice(0, 4)}`
}
