import { useState } from 'react'
import { quietButton } from '../adminUi'
import type { ExceptionSection, InsightsFilters, InsightsOverview } from './api'
import Funnel from './charts/Funnel'
import TrendChart from './charts/TrendChart'
import { dailyTable } from './csv'
import { Actions, Card, CsvButton, DataNotices, Kpi, Segmented } from './ui'
import { change, count, formatINR, shortDay, shortINR } from './format'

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

const SECTION_LABEL: Record<ExceptionSection, string> = { orders: 'Open orders', returns: 'Open returns', inventory: 'Open inventory', settings: 'Open settings' }

export default function Overview({
  data,
  filters,
  filtered,
  onOpen,
}: {
  data: InsightsOverview
  filters: InsightsFilters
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
      <DataNotices
        demoOrders={meta.demoOrders}
        orders={now.orders}
        smallSample={meta.smallSample}
        smallSampleBelow={meta.smallSampleBelow}
        empty={`No paid orders between ${shortDay(period.from)} and ${shortDay(period.to)}${filtered ? ' with these filters' : ''}. Try a longer period${filtered ? ' or clear the filters' : ''}.`}
      />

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
            <Actions>
              <Segmented label="Measure" value={metric} options={METRICS} onChange={setMetric} />
              <CsvButton what="daily figures" table={dailyTable(data)} filters={filters} />
            </Actions>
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
