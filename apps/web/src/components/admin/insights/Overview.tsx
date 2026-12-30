import { useState, type CSSProperties, type ReactNode } from 'react'
import { cardClass, quietButton } from '../adminUi'
import type { ExceptionSection, InsightsOverview } from './api'
import Funnel from './charts/Funnel'
import Sparkline from './charts/Sparkline'
import TrendChart from './charts/TrendChart'
import { change, count, formatINR, shortDay, shortINR, type Change } from './format'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Overview. Every figure comes from GET /admin/insights/overview;
 * nothing is added up here.
 * ──────────────────────────────────────────────────────────────────────────── */

type Metric = 'gross' | 'orders' | 'units'
const METRICS: { value: Metric; label: string }[] = [
  { value: 'gross', label: 'Revenue' },
  { value: 'orders', label: 'Paid orders' },
  { value: 'units', label: 'Units' },
]

function ChangeText({ c, days, goodWhenUp = true }: { c: Change; days: number; goodWhenUp?: boolean }) {
  const span = `vs previous ${days} day${days === 1 ? '' : 's'}`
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

function Kpi({ label, value, hint, c, days, spark, goodWhenUp, index }: { label: string; value: string; hint?: string; c: Change; days: number; spark: number[]; goodWhenUp?: boolean; index: number }) {
  return (
    <div style={{ '--i': index } as CSSProperties} className={`adm-rise flex min-w-0 flex-col p-4 ${cardClass}`}>
      <p className="truncate text-[10px] font-mono uppercase tracking-[0.16em] text-[#4a584a]">{label}</p>
      <p className="mt-1.5 truncate text-2xl font-bold tabular-nums text-[#1b261b]">{value}</p>
      <p className="mt-1 text-[11px] leading-snug">
        <ChangeText c={c} days={days} goodWhenUp={goodWhenUp} />
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-[#4a584a]">{hint}</p>}
      <div className="mt-auto">
        <Sparkline values={spark} />
      </div>
    </div>
  )
}

function Card({ title, note, action, className = '', children }: { title: string; note?: string; action?: ReactNode; className?: string; children: ReactNode }) {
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

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  return (
    <div role="note" className={`mb-4 rounded-xl px-4 py-3 text-sm ${tone === 'warn' ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-[#1b261b]/[0.04] text-[#1b261b] ring-1 ring-[#1b261b]/[0.08]'}`}>
      {children}
    </div>
  )
}

const SECTION_LABEL: Record<ExceptionSection, string> = { orders: 'Open orders', returns: 'Open returns', inventory: 'Open inventory', settings: 'Open settings' }

export default function Overview({
  data,
  filtered,
  onOpen,
}: {
  data: InsightsOverview
  filtered: boolean
  onOpen: (section: ExceptionSection, orderStatus?: 'paid' | 'shipped' | 'cancelled') => void
}) {
  const [metric, setMetric] = useState<Metric>('gross')
  const { current: now, previous: before, period, previousPeriod, daily, previousDaily, funnel, meta } = data
  const days = period.days
  const spark = (key: Metric | 'refunds') => daily.map((d) => d[key])
  const fmt = metric === 'gross' ? formatINR : count
  const axis = metric === 'gross' ? shortINR : (n: number) => count(Math.round(n))
  const waiting = data.exceptions.filter((e) => e.count > 0)

  return (
    <div>
      {meta.demoOrders > 0 && (
        <Banner tone="warn">
          <b>Demo orders are included.</b> This database holds {count(meta.demoOrders)} made-up orders from the local demo seed. Remove them with <code className="font-mono text-xs">npm run db:seed:demo -- --remove</code>.
        </Banner>
      )}
      {now.orders === 0 ? (
        <Banner>
          No paid orders between {shortDay(period.from)} and {shortDay(period.to)}{filtered ? ' with these filters' : ''}. Try a longer period{filtered ? ' or clear the filters' : ''}.
        </Banner>
      ) : (
        meta.smallSample && (
          <Banner tone="warn">
            Only {count(now.orders)} paid order{now.orders === 1 ? '' : 's'} in this period. With fewer than {meta.smallSampleBelow}, the changes below are too small to draw conclusions from.
          </Banner>
        )
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi index={0} label="Revenue" value={formatINR(now.gross)} hint={`${formatINR(now.net)} after refunds`} c={change(now.gross, before.gross, before.orders)} days={days} spark={spark('gross')} />
        <Kpi index={1} label="Paid orders" value={count(now.orders)} hint={now.cancelledAfterPayment ? `${count(now.cancelledAfterPayment)} cancelled after payment` : undefined} c={change(now.orders, before.orders)} days={days} spark={spark('orders')} />
        <Kpi index={2} label="Average order" value={formatINR(now.averageOrder)} c={change(now.averageOrder, before.averageOrder, before.orders)} days={days} spark={daily.map((d) => (d.orders ? d.gross / d.orders : 0))} />
        <Kpi index={3} label="Units sold" value={count(now.units)} c={change(now.units, before.units)} days={days} spark={spark('units')} />
        <Kpi index={4} label="Refunds" value={formatINR(now.refunds)} c={change(now.refunds, before.refunds, before.orders)} days={days} spark={spark('refunds')} goodWhenUp={false} />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-8"
          title="Daily trend"
          note={`India days. The dashed line is ${shortDay(previousPeriod.from)} to ${shortDay(previousPeriod.to)}, day for day.`}
          action={
            <div className="inline-flex rounded-xl bg-[#1b261b]/[0.05] p-1" role="group" aria-label="Measure">
              {METRICS.map((m) => (
                <button
                  key={m.value}
                  onClick={() => setMetric(m.value)}
                  aria-pressed={metric === m.value}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${metric === m.value ? 'bg-white text-[#1b261b] shadow-sm' : 'text-[#4a584a] hover:text-[#1b261b]'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          }
        >
          <TrendChart
            label={METRICS.find((m) => m.value === metric)!.label}
            days={daily.map((d) => d.day)}
            current={daily.map((d) => d[metric])}
            previous={previousDaily.map((d) => d[metric])}
            previousDays={previousDaily.map((d) => d.day)}
            format={fmt}
            axisFormat={axis}
          />
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#4a584a]">
            <span className="inline-flex items-center gap-2">
              <i className="inline-block h-0.5 w-5 bg-[#4a7333]" /> This period
            </span>
            <span className="inline-flex items-center gap-2">
              <i className="inline-block w-5 border-t-2 border-dashed border-[#1b261b]/30" /> Previous period
            </span>
          </div>
        </Card>

        <Card
          className="lg:col-span-4"
          title="Order funnel"
          note={`Carts started in this period${funnel.clipped ? `, within the last ${funnel.keptDays} days` : ''}. Carts carry no source or address, so filters do not apply here.`}
        >
          {funnel.carts === 0 ? (
            <p className="text-sm text-[#4a584a]">{funnel.clipped && funnel.ordered === 0 ? `Carts are kept for ${funnel.keptDays} days, so there are none this far back.` : 'No carts were started in this period.'}</p>
          ) : (
            <>
              <Funnel
                steps={[
                  { label: 'Carts with something in them', value: funnel.carts },
                  { label: 'Reached checkout', value: funnel.checkout },
                  { label: 'Placed an order', value: funnel.ordered },
                  { label: 'Paid', value: funnel.paid },
                  { label: 'Delivered', value: funnel.delivered },
                ]}
              />
              <p className="mt-3 text-xs text-[#4a584a]">
                {count(funnel.abandoned)} left without paying, as the Carts tab counts them.
              </p>
            </>
          )}
        </Card>

        <Card className="lg:col-span-12" title="Needs action" note="Right now, whatever period is chosen.">
          {waiting.length === 0 ? (
            <p className="text-sm text-[#4a584a]">Nothing is waiting. Every check below is clear.</p>
          ) : null}
          <ul className="divide-y divide-[#1b261b]/[0.07]">
            {data.exceptions.map((e) => (
              <li key={e.key} className="flex flex-wrap items-center gap-3 py-2.5">
                <b className={`w-12 shrink-0 text-right text-lg tabular-nums ${e.count ? 'text-[#1b261b]' : 'text-[#1b261b]/25'}`}>{count(e.count)}</b>
                <span className={`min-w-0 flex-1 text-sm ${e.count ? 'text-[#1b261b]' : 'text-[#4a584a]'}`}>{e.label}</span>
                {e.count > 0 && (
                  <button onClick={() => onOpen(e.section, e.orderStatus)} className={quietButton}>
                    {SECTION_LABEL[e.section]}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <p className="mt-6 max-w-3xl text-xs leading-relaxed text-[#4a584a]">
        Revenue is what customers paid for orders paid in the period: after discounts, with shipping and GST, counted on the day of payment even if the order was cancelled later. Refunds are counted on the day they went through. Without filters these figures match Reports for the same days.
        {filtered && ' With a category filter, orders that include that category are counted and units count only its packs.'}
      </p>
    </div>
  )
}
