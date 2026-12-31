import { useState } from 'react'
import type { InsightsFilters, InsightsSources } from './api'
import StackedBars from './charts/StackedBars'
import { change, count, formatINR, shortDay, shortINR } from './format'
import { campaignsTable, dailySourcesTable, sourcesTable } from './csv'
import { Actions, Card, ChangeText, CsvButton, DataNotices, Kpi, Segmented } from './ui'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Sources: where paying customers came from, by source, medium and
 * campaign. Figures come from GET /admin/insights/sources.
 * ──────────────────────────────────────────────────────────────────────────── */

/*
 * Categorical colours for the top sources, validated together with the
 * dataviz palette checker (adjacent pairs, light surface): brand green, blue,
 * orange, violet, amber. Orange and amber sit under 3:1 on white, so every
 * colour is named in the legend, the readout and the offscreen table.
 */
const SLOTS = ['#4a7333', '#257de0', '#f47230', '#6a4ce2', '#f2a600']
const OTHER_COLOR = '#a3aba3'

/* A source keeps its colour for the session, so changing a filter never repaints it. */
const assigned = new Map<string, string>()
function colorsFor(keys: string[], otherKey: string): Map<string, string> {
  const out = new Map<string, string>()
  const taken = new Set<string>()
  for (const k of keys) {
    const c = assigned.get(k)
    if (k !== otherKey && c && !taken.has(c)) {
      out.set(k, c)
      taken.add(c)
    }
  }
  for (const k of keys) {
    if (k === otherKey) out.set(k, OTHER_COLOR)
    else if (!out.has(k)) {
      const free = SLOTS.find((c) => !taken.has(c)) ?? OTHER_COLOR
      out.set(k, free)
      taken.add(free)
      assigned.set(k, free)
    }
  }
  return out
}

type Measure = 'revenue' | 'orders'
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

export default function Sources({ data, filters, onFilter }: { data: InsightsSources; filters: InsightsFilters; onFilter: (change: Partial<InsightsFilters>) => void }) {
  const [measure, setMeasure] = useState<Measure>('revenue')
  const { totals, period, meta, daily } = data
  const days = period.days
  const colors = colorsFor(
    daily.series.map((s) => s.key),
    meta.otherKey,
  )
  const topRevenue = Math.max(0, ...data.sources.map((s) => s.revenue))
  const direct = data.sources.find((s) => s.key === meta.directKey)

  return (
    <div>
      <DataNotices
        demoOrders={meta.demoOrders}
        orders={totals.orders}
        smallSample={meta.smallSample}
        smallSampleBelow={meta.smallSampleBelow}
        empty={`No paid orders between ${shortDay(period.from)} and ${shortDay(period.to)} with these filters.`}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi index={0} label="Revenue" value={formatINR(totals.revenue)} c={change(totals.revenue, totals.previousRevenue, totals.previousOrders)} days={days} hint="Matches Overview" />
        <Kpi index={1} label="Orders with a known source" value={`${pct(totals.knownOrders, totals.orders)}%`} days={days} hint={`${count(totals.knownOrders)} of ${count(totals.orders)} orders`} />
        <Kpi index={2} label="Sources" value={count(totals.sources)} days={days} hint="Including direct or unknown" />
        <Kpi index={3} label="New customers" value={count(totals.firstOrders)} days={days} hint="Orders that were a first order ever" />
      </div>

      <div className="grid gap-4">
        <Card
          title="Daily, by source"
          note={`India days. The top ${daily.series.filter((s) => s.key !== meta.otherKey).length} sources by revenue get their own colour; the rest are folded into Everything else.`}
          action={
            <Actions>
              <Segmented
                label="Measure"
                value={measure}
                onChange={setMeasure}
                options={[
                  { value: 'revenue', label: 'Revenue' },
                  { value: 'orders', label: 'Orders' },
                ]}
              />
              <CsvButton what="daily figures by source" table={dailySourcesTable(data)} filters={filters} />
            </Actions>
          }
        >
          {daily.series.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No orders to draw.</p>
          ) : (
            <StackedBars
              label={measure === 'revenue' ? 'Revenue' : 'Paid orders'}
              days={daily.days}
              series={daily.series.map((s) => ({
                key: s.key,
                label: s.label,
                color: colors.get(s.key)!,
                values: s[measure],
              }))}
              format={measure === 'revenue' ? formatINR : count}
              axisFormat={measure === 'revenue' ? shortINR : (n) => count(Math.round(n))}
            />
          )}
        </Card>

        <Card
          title="By source"
          action={<CsvButton what="sources" table={sourcesTable(data)} filters={filters} />}
          note={
            <>
              Paid orders, cancelled ones included, so these add up to revenue on Overview; Reports leaves cancelled orders out of its source table. Direct or unknown is every order with no tagged
              link, ad click or referring site
              {direct ? `: ${pct(direct.orders, totals.orders)}% of orders here.` : '.'}
              {!filters.source && ' Choose a source to filter every view by it.'}
            </>
          }
        >
          {data.sources.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No sources in this period.</p>
          ) : (
            <ol className="divide-y divide-[#1b261b]/[0.07]">
              {data.sources.map((s) => {
                const row = (
                  <span className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3 text-left md:grid-cols-[minmax(9rem,1.2fr)_2fr_6.5rem_4.5rem_6rem_5rem_10rem]">
                    <span className="flex min-w-0 items-center gap-2">
                      <i aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colors.get(s.key) ?? OTHER_COLOR }} />
                      <span className="truncate text-sm font-semibold text-[#1b261b]">{s.label}</span>
                    </span>
                    <span className="text-right text-sm font-semibold tabular-nums text-[#1b261b] md:order-3">{formatINR(s.revenue)}</span>
                    <span className="col-span-2 md:order-2 md:col-span-1">
                      <span className="block h-2 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
                        <span
                          className="block h-full rounded-r bg-[#8bb56e]"
                          style={{
                            width: `${topRevenue ? Math.max(s.revenue ? 1.5 : 0, (s.revenue / topRevenue) * 100) : 0}%`,
                          }}
                        />
                      </span>
                    </span>
                    <span className="col-span-2 flex flex-wrap gap-x-4 text-xs tabular-nums text-[#4a584a] md:order-4 md:col-span-4 md:grid md:grid-cols-[4.5rem_6rem_5rem_10rem] md:text-right">
                      <span>{count(s.orders)} orders</span>
                      <span>avg {formatINR(s.averageOrder)}</span>
                      <span>{count(s.firstOrders)} new</span>
                      <span className="md:text-right">
                        <ChangeText c={change(s.revenue, s.previousRevenue, s.previousOrders)} days={days} short />
                      </span>
                    </span>
                  </span>
                )
                return (
                  <li key={s.key}>
                    {filters.source ? (
                      row
                    ) : (
                      <button onClick={() => onFilter({ source: s.key })} className="block w-full rounded-lg hover:bg-[#1b261b]/[0.03]" aria-label={`Filter by ${s.label}`}>
                        {row}
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </Card>

        <Card title="Campaigns" action={<CsvButton what="campaigns" table={campaignsTable(data)} filters={filters} />} note="Orders that came through a tagged link, an ad click or a referring site, split by medium and campaign.">
          {data.campaigns.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No tagged or referred orders in this period.</p>
          ) : (
            <div className="-mx-4 overflow-x-auto sm:-mx-5">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-mono uppercase tracking-[0.12em] text-[#4a584a]">
                    <th className="sticky left-0 z-10 bg-white py-2 pl-4 pr-3 font-normal sm:pl-5">Source</th>
                    <th className="px-3 py-2 font-normal">Medium</th>
                    <th className="px-3 py-2 font-normal">Campaign</th>
                    <th className="px-3 py-2 text-right font-normal">Orders</th>
                    <th className="px-3 py-2 text-right font-normal">Revenue</th>
                    <th className="px-3 py-2 text-right font-normal">Avg order</th>
                    <th className="py-2 pl-3 pr-4 text-right font-normal sm:pr-5">New customers</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {data.campaigns.map((c, i) => (
                    <tr key={i} className="border-t border-[#1b261b]/[0.07]">
                      <th scope="row" className="sticky left-0 z-10 max-w-[12rem] truncate bg-white py-2 pl-4 pr-3 text-left font-semibold text-[#1b261b] sm:pl-5">
                        {c.source}
                      </th>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{c.medium ?? 'Not tagged'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{c.campaign ?? 'Not tagged'}</td>
                      <td className="px-3 py-2 text-right">{count(c.orders)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-[#1b261b]">{formatINR(c.revenue)}</td>
                      <td className="px-3 py-2 text-right">{formatINR(c.averageOrder)}</td>
                      <td className="py-2 pl-3 pr-4 text-right sm:pr-5">{count(c.firstOrders)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
