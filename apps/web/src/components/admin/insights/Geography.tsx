import { INDIAN_STATES } from '@elegantsip/shared/indianStates'
import type { InsightsFilters, InsightsGeography } from './api'
import IndiaMap from './charts/IndiaMap'
import { change, count, formatINR, shortDay } from './format'
import { citiesTable, pincodesTable, statesTable, type CsvTable } from './csv'
import { Card, ChangeText, CsvButton, DataNotices, Kpi } from './ui'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Geography: where orders are shipped, by state, city and pincode.
 * Figures come from GET /admin/insights/geography.
 * ──────────────────────────────────────────────────────────────────────────── */

const UNPLACED = new Set(['Not given', 'Not recognised'])
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

function PlacesTable({
  title,
  note,
  rows,
  first,
  table,
  filters,
}: {
  title: string
  note: string
  table: CsvTable
  filters: InsightsFilters
  rows: {
    key: string
    label: string
    sub: string
    orders: number
    revenue: number
    customers: number
    averageOrder: number
  }[]
  first: string
}) {
  return (
    <Card title={title} note={note} action={<CsvButton what={title.toLowerCase()} table={table} filters={filters} />}>
      {rows.length === 0 ? (
        <p className="text-sm text-[#4a584a]">No orders in this period.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="w-full min-w-[30rem] text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-[0.12em] text-[#4a584a]">
                <th className="sticky left-0 z-10 bg-white py-2 pl-4 pr-3 font-normal sm:pl-5">{first}</th>
                <th className="px-3 py-2 text-right font-normal">Revenue</th>
                <th className="px-3 py-2 text-right font-normal">Orders</th>
                <th className="px-3 py-2 text-right font-normal">Customers</th>
                <th className="py-2 pl-3 pr-4 text-right font-normal sm:pr-5">Avg order</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-[#1b261b]/[0.07]">
                  <th scope="row" className="sticky left-0 z-10 max-w-[13rem] bg-white py-2 pl-4 pr-3 text-left font-normal sm:pl-5">
                    <span className="block truncate font-semibold text-[#1b261b]">{r.label}</span>
                    <span className="block truncate text-xs text-[#4a584a]">{r.sub}</span>
                  </th>
                  <td className="px-3 py-2 text-right font-semibold text-[#1b261b]">{formatINR(r.revenue)}</td>
                  <td className="px-3 py-2 text-right">{count(r.orders)}</td>
                  <td className="px-3 py-2 text-right">{count(r.customers)}</td>
                  <td className="py-2 pl-3 pr-4 text-right sm:pr-5">{formatINR(r.averageOrder)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

export default function Geography({ data, filters, onFilter }: { data: InsightsGeography; filters: InsightsFilters; onFilter: (change: Partial<InsightsFilters>) => void }) {
  const { totals, period, meta } = data
  const days = period.days
  const previousRevenue = data.states.reduce((a, s) => a + s.previousRevenue, 0)
  const previousOrders = data.states.reduce((a, s) => a + s.previousOrders, 0)
  const placed = data.states.filter((s) => !UNPLACED.has(s.state))
  const top = placed[0]
  const byState = new Map(data.states.map((s) => [s.state, s]))
  const revenueByState = new Map(placed.map((s) => [s.state, s.revenue]))
  const topRevenue = Math.max(0, ...data.states.map((s) => s.revenue))
  const pick = (state: string) => onFilter({ state: filters.state === state ? undefined : state })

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
        <Kpi index={0} label="Revenue" value={formatINR(totals.revenue)} c={change(totals.revenue, previousRevenue, previousOrders)} days={days} hint="Matches Overview" />
        <Kpi index={1} label="States and UTs" value={`${count(totals.states)} of ${INDIAN_STATES.length}`} days={days} hint="With at least one order" />
        <Kpi index={2} label="Top state" value={top ? top.state : 'None'} days={days} hint={top ? `${pct(top.revenue, totals.revenue)}% of revenue` : undefined} />
        <Kpi index={3} label="State unclear" value={count(totals.unplacedOrders)} days={days} hint="Orders with no state or one we could not match" />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-7 lg:self-start"
          title="Revenue by state"
          note={filters.state ? 'Choose the outlined state again, or remove its chip, to see all of India.' : 'Shading follows revenue. Choose a state to filter every view by it.'}
        >
          <IndiaMap
            values={revenueByState}
            selected={filters.state}
            onPick={pick}
            describe={(state) => {
              const s = byState.get(state)
              return s ? `${formatINR(s.revenue)}, ${count(s.orders)} order${s.orders === 1 ? '' : 's'}` : 'No orders'
            }}
          />
        </Card>

        <Card
          className="lg:col-span-5"
          title="States"
          note="Paid orders, cancelled ones included, by shipping address. These add up to revenue on Overview."
          action={<CsvButton what="states" table={statesTable(data)} filters={filters} />}
        >
          {data.states.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No orders in this period.</p>
          ) : (
            <ol className="max-h-[36rem] divide-y divide-[#1b261b]/[0.07] overflow-y-auto pr-1">
              {data.states.map((s) => {
                const unplaced = UNPLACED.has(s.state)
                const body = (
                  <span className="block py-2.5 text-left">
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className={`truncate ${unplaced ? 'italic text-[#4a584a]' : 'font-semibold text-[#1b261b]'}`}>{s.state}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#1b261b]">{formatINR(s.revenue)}</span>
                    </span>
                    <span className="mt-1 block h-2 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
                      <span
                        className={`block h-full rounded-r ${unplaced ? 'bg-[#a3aba3]' : 'bg-[#8bb56e]'}`}
                        style={{
                          width: `${topRevenue ? Math.max(s.revenue ? 1.5 : 0, (s.revenue / topRevenue) * 100) : 0}%`,
                        }}
                      />
                    </span>
                    <span className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-[#4a584a]">
                      <span>
                        {count(s.orders)} orders, {count(s.customers)} customers
                      </span>
                      <ChangeText c={change(s.revenue, s.previousRevenue, s.previousOrders)} days={days} short />
                    </span>
                  </span>
                )
                return (
                  <li key={s.state}>
                    {unplaced ? (
                      body
                    ) : (
                      <button
                        onClick={() => pick(s.state)}
                        aria-pressed={filters.state === s.state}
                        aria-label={`${filters.state === s.state ? 'Clear the filter for' : 'Filter by'} ${s.state}`}
                        className="block w-full rounded-lg px-1 hover:bg-[#1b261b]/[0.03]"
                      >
                        {body}
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </Card>

        <div className="min-w-0 lg:col-span-6">
          <PlacesTable
            title="Top cities"
            first="City"
            table={citiesTable(data)}
            filters={filters}
            note="By revenue. A town typed in different ways counts once; the same name in two states stays apart."
            rows={data.cities.map((c) => ({
              key: `${c.city}|${c.state}`,
              label: c.city,
              sub: c.state,
              ...c,
            }))}
          />
        </div>
        <div className="min-w-0 lg:col-span-6">
          <PlacesTable
            title="Top pincodes"
            first="Pincode"
            table={pincodesTable(data)}
            filters={filters}
            note="By revenue, with the city most orders gave."
            rows={data.pincodes.map((c) => ({
              key: c.pincode,
              label: c.pincode,
              sub: `${c.city}, ${c.state}`,
              ...c,
            }))}
          />
        </div>
      </div>
    </div>
  )
}
