import type { CSSProperties, ReactNode } from 'react'
import { cardClass, quietButton } from '../adminUi'
import { useCan } from '../permissions'
import type { InsightsFilters } from './api'
import Sparkline from './charts/Sparkline'
import { saveTable, type CsvTable } from './csv'
import type { Change } from './format'

/* Building blocks shared by the Insights views. */

/** Card anatomy: title, a one-line note on what is counted, an optional control, then the content. */
export function Card({ title, note, action, className = '', children }: { title: string; note?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-[#1b261b]/[0.08] bg-white p-4 shadow-[0_1px_2px_rgba(15,22,15,0.04)] sm:p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-[12rem] flex-1">
          <h2 className="text-sm font-bold text-[#1b261b]">{title}</h2>
          {note && <p className="mt-0.5 text-xs text-[#4a584a]">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Saves a card's table as a CSV file. Shown only to staff who may export data. */
export function CsvButton({ table, filters, what }: { table: CsvTable; filters: InsightsFilters; what: string }) {
  const can = useCan()
  if (!can('data.export')) return null
  return (
    <button type="button" onClick={() => saveTable(table, filters)} disabled={table.rows.length === 0} aria-label={`Download ${what} as CSV`} title={`Download ${what} as CSV`} className={`${quietButton} shrink-0`}>
      CSV
    </button>
  )
}

/** A card's controls side by side, wrapping on narrow screens. */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  return (
    <div role="note" className={`mb-4 rounded-xl px-4 py-3 text-sm ${tone === 'warn' ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-[#1b261b]/[0.04] text-[#1b261b] ring-1 ring-[#1b261b]/[0.08]'}`}>
      {children}
    </div>
  )
}

/** A small set of mutually exclusive buttons. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex shrink-0 rounded-xl bg-[#1b261b]/[0.05] p-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${value === o.value ? 'bg-white text-[#1b261b] shadow-sm' : 'text-[#4a584a] hover:text-[#1b261b]'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A toggle chip for explorer filters. */
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${on ? 'bg-[#8bb56e]/20 text-[#315b26] ring-1 ring-[#8bb56e]' : 'bg-white text-[#4a584a] ring-1 ring-[#1b261b]/10 hover:ring-[#8bb56e]'}`}
    >
      {children}
    </button>
  )
}

/** Demo-data and sample-size notices every view shows the same way. */
export function DataNotices({ demoOrders, orders, smallSample, smallSampleBelow, empty }: { demoOrders: number; orders: number; smallSample: boolean; smallSampleBelow: number; empty: ReactNode }) {
  return (
    <>
      {demoOrders > 0 && (
        <Banner tone="warn">
          <b>Demo orders are included.</b> This database holds {demoOrders.toLocaleString('en-IN')} made-up orders from the local demo seed. Remove them with <code className="font-mono text-xs">npm run db:seed:demo -- --remove</code>.
        </Banner>
      )}
      {orders === 0 ? (
        <Banner>{empty}</Banner>
      ) : (
        smallSample && (
          <Banner tone="warn">
            Only {orders.toLocaleString('en-IN')} paid order{orders === 1 ? '' : 's'} in this view. With fewer than {smallSampleBelow}, the changes below are too small to draw conclusions from.
          </Banner>
        )
      )}
    </>
  )
}

export function ChangeText({ c, days, goodWhenUp = true, short = false }: { c: Change; days: number; goodWhenUp?: boolean; short?: boolean }) {
  const span = `vs previous ${days} day${days === 1 ? '' : 's'}`
  if (short) {
    if (c.kind === 'none') return <span className="text-[#4a584a]">Too few to compare</span>
    if (c.kind === 'new') return <span className="text-[#4a584a]">New this period</span>
    if (c.kind === 'flat') return <span className="text-[#4a584a]">About the same</span>
    return (
      <b className={`font-semibold ${(c.kind === 'up') === goodWhenUp ? 'text-[#315b26]' : 'text-rose-700'}`}>
        {c.kind === 'up' ? 'Up' : 'Down'} {c.percent}%
      </b>
    )
  }
  if (c.kind === 'none') return <span className="text-[#4a584a]">Too little to compare {span.replace('vs ', 'with the ')}</span>
  if (c.kind === 'new') return <span className="text-[#4a584a]">None in the previous {days} days</span>
  if (c.kind === 'flat') return <span className="text-[#4a584a]">About the same {span}</span>
  const good = (c.kind === 'up') === goodWhenUp
  return (
    <span className={good ? 'text-[#315b26]' : 'text-rose-700'}>
      <b className="font-semibold tabular-nums">
        {c.kind === 'up' ? 'Up' : 'Down'} {c.percent}%
      </b>{' '}
      <span className="text-[#4a584a]">{span}</span>
    </span>
  )
}

export function Kpi({ label, value, hint, c, days, spark, goodWhenUp, index }: { label: string; value: string; hint?: string; c?: Change; days: number; spark?: number[]; goodWhenUp?: boolean; index: number }) {
  return (
    <div style={{ '--i': index } as CSSProperties} className={`adm-rise flex min-w-0 flex-col p-4 ${cardClass}`}>
      <p className="truncate text-[10px] font-mono uppercase tracking-[0.16em] text-[#4a584a]">{label}</p>
      <p className="mt-1.5 truncate text-2xl font-bold tabular-nums text-[#1b261b]">{value}</p>
      {c && (
        <p className="mt-1 text-[11px] leading-snug">
          <ChangeText c={c} days={days} goodWhenUp={goodWhenUp} />
        </p>
      )}
      {hint && <p className="mt-0.5 text-[11px] text-[#4a584a]">{hint}</p>}
      <div className="mt-auto">
        {spark && <Sparkline values={spark} />}
      </div>
    </div>
  )
}

