import { whoCan } from '../permissions'
import type { InsightsCustomers, InsightsFilters } from './api'
import { change, count, dayInYear, formatINR, shortDay } from './format'
import { customerMixTable, secondOrdersTable, topCustomersTable } from './csv'
import { Card, CsvButton, DataNotices, Kpi } from './ui'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Customers: who is new, who comes back and how soon, and who spends
 * most. Figures come from GET /admin/insights/customers; contacts arrive
 * already masked for staff who may not see them.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Fewer second orders than this and the spread is shown but flagged. */
const FEW_SECOND_ORDERS = 5

const BUCKET_LABEL: Record<string, string> = {
  '7': 'Under 1 week',
  '14': '1 to 2 weeks',
  '28': '2 to 4 weeks',
  '56': '1 to 2 months',
  '91': '2 to 3 months',
  '182': '3 to 6 months',
  null: '6 months or more',
}

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

/** One row of a two-part split: a 100% bar with both parts named. */
function Split({ label, a, b, format = count }: { label: string; a: { name: string; value: number }; b: { name: string; value: number }; format?: (n: number) => string }) {
  const total = a.value + b.value
  const share = pct(a.value, total)
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-[#1b261b]">{label}</span>
        <span className="text-xs tabular-nums text-[#4a584a]">{format(total)}</span>
      </div>
      <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-[#1b261b]/[0.05]" role="img" aria-label={`${a.name} ${format(a.value)}, ${b.name} ${format(b.value)}`}>
        {total > 0 && (
          <>
            <div className="h-full bg-[#4a7333]" style={{ width: `${share}%` }} />
            <div className="h-full bg-[#8bb56e]/60" style={{ width: `${100 - share}%` }} />
          </>
        )}
      </div>
      <div className="mt-1 flex flex-wrap justify-between gap-x-4 text-xs tabular-nums text-[#4a584a]">
        <span>
          <i aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#4a7333]" />
          {a.name} <b className="font-semibold text-[#1b261b]">{format(a.value)}</b> {total > 0 && `(${share}%)`}
        </span>
        <span>
          <i aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#8bb56e]/60" />
          {b.name} <b className="font-semibold text-[#1b261b]">{format(b.value)}</b> {total > 0 && `(${100 - share}%)`}
        </span>
      </div>
    </div>
  )
}

export default function Customers({ data, filters, filtered }: { data: InsightsCustomers; filters: InsightsFilters; filtered: boolean }) {
  const { current: now, previous: before, period, secondOrders: gaps, meta } = data
  const days = period.days
  const repeatShare = pct(now.repeatOrderRevenue, now.firstOrderRevenue + now.repeatOrderRevenue)
  const tallest = Math.max(0, ...gaps.buckets.map((b) => b.customers))

  return (
    <div>
      <DataNotices
        demoOrders={meta.demoOrders}
        orders={now.customers}
        smallSample={meta.smallSample}
        smallSampleBelow={meta.smallSampleBelow}
        empty={`No customer paid for an order between ${shortDay(period.from)} and ${shortDay(period.to)}${filtered ? ' with these filters' : ''}.`}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi index={0} label="Customers" value={count(now.customers)} c={change(now.customers, before.customers)} days={days} hint="Paid at least once in the period" />
        <Kpi index={1} label="New customers" value={count(now.newCustomers)} c={change(now.newCustomers, before.newCustomers)} days={days} hint="First order ever" />
        <Kpi index={2} label="Returning" value={count(now.returningCustomers)} c={change(now.returningCustomers, before.returningCustomers)} days={days} hint="Had ordered before" />
        <Kpi index={3} label="Revenue from repeat orders" value={`${repeatShare}%`} days={days} hint={`${formatINR(now.repeatOrderRevenue)} of ${formatINR(now.firstOrderRevenue + now.repeatOrderRevenue)}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="New and returning"
          note="A customer is one email address, so guest and account orders from it count together. A first order is someone's first paid order ever."
          action={<CsvButton what="new and returning customers" table={customerMixTable(data)} filters={filters} />}
        >
          <div className="space-y-5">
            <Split label="Customers" a={{ name: 'New', value: now.newCustomers }} b={{ name: 'Returning', value: now.returningCustomers }} />
            <Split label="Orders" a={{ name: 'First orders', value: now.firstOrders }} b={{ name: 'Repeat orders', value: now.repeatOrders }} />
            <Split label="Revenue" a={{ name: 'First orders', value: now.firstOrderRevenue }} b={{ name: 'Repeat orders', value: now.repeatOrderRevenue }} format={formatINR} />
            <Split label="How they checked out" a={{ name: 'With an account', value: now.accounts }} b={{ name: 'As a guest', value: now.guests }} />
          </div>
          <p className="mt-4 text-xs text-[#4a584a]">
            {count(now.orderedAgain)} of {count(now.customers)} customers placed a repeat order in this period.
          </p>
        </Card>

        <Card
          title="Time to a second order"
          note="For customers whose second paid order came in this period: how long after their first."
          action={<CsvButton what="time to a second order" table={secondOrdersTable(data, BUCKET_LABEL)} filters={filters} />}
        >
          {gaps.customers === 0 ? (
            <p className="text-sm text-[#4a584a]">No one placed a second order in this period.</p>
          ) : (
            <>
              <p className="text-sm text-[#4a584a]">
                Median <b className="text-2xl font-bold tabular-nums text-[#1b261b]">{count(gaps.medianDays ?? 0)}</b> day{gaps.medianDays === 1 ? '' : 's'}, from {count(gaps.customers)} customer{gaps.customers === 1 ? '' : 's'}.
              </p>
              {gaps.customers < FEW_SECOND_ORDERS && <p className="mt-1 text-xs font-semibold text-amber-700">Too few second orders to read much into.</p>}
              <ul className="mt-4 space-y-2">
                {gaps.buckets.map((b) => (
                  <li key={String(b.upToDays)} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-xs">
                    <span className="text-[#4a584a]">{BUCKET_LABEL[String(b.upToDays)]}</span>
                    <span className="h-3 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
                      <span className="block h-full rounded-r bg-[#8bb56e]" style={{ width: `${tallest ? Math.max(b.customers ? 2 : 0, (b.customers / tallest) * 100) : 0}%` }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums text-[#1b261b]">{count(b.customers)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card
          className="lg:col-span-2"
          title="Top customers"
          action={<CsvButton what="top customers" table={topCustomersTable(data)} filters={filters} />}
          note={
            meta.contactsMasked
              ? `By what they paid in the period. Emails and phones are partly hidden for your role; full details show for ${whoCan('insights.customerContact')}.`
              : 'By what they paid in the period, after discounts, with shipping and GST.'
          }
        >
          {data.topCustomers.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No customers in this period.</p>
          ) : (
            <div className="-mx-4 overflow-x-auto sm:-mx-5">
              <table className="w-full min-w-[48rem] text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-mono uppercase tracking-[0.12em] text-[#4a584a]">
                    <th className="sticky left-0 z-10 bg-white py-2 pl-4 pr-3 font-normal sm:pl-5">Customer</th>
                    <th className="px-3 py-2 text-right font-normal">Paid</th>
                    <th className="px-3 py-2 text-right font-normal">Orders</th>
                    <th className="px-3 py-2 text-right font-normal">Orders ever</th>
                    <th className="px-3 py-2 font-normal">First order</th>
                    <th className="px-3 py-2 font-normal">Last order</th>
                    <th className="px-3 py-2 font-normal">State</th>
                    <th className="py-2 pl-3 pr-4 font-normal sm:pr-5">Phone</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {data.topCustomers.map((c, i) => (
                    <tr key={i} className="border-t border-[#1b261b]/[0.07]">
                      <th scope="row" className="sticky left-0 z-10 max-w-[15rem] bg-white py-2 pl-4 pr-3 text-left font-normal sm:pl-5">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-semibold text-[#1b261b]">{c.name}</span>
                          <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${c.account ? 'bg-[#8bb56e]/15 text-[#315b26]' : 'bg-[#1b261b]/[0.05] text-[#4a584a]'}`}>{c.account ? 'Account' : 'Guest'}</span>
                        </span>
                        <span className="block truncate text-xs text-[#4a584a]">{c.email}</span>
                      </th>
                      <td className="px-3 py-2 text-right font-semibold text-[#1b261b]">{formatINR(c.revenue)}</td>
                      <td className="px-3 py-2 text-right">{count(c.orders)}</td>
                      <td className="px-3 py-2 text-right">{count(c.ordersEver)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{dayInYear(c.firstOrderDay, period.to.slice(0, 4))}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{dayInYear(c.lastOrderDay, period.to.slice(0, 4))}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{c.state}</td>
                      <td className="whitespace-nowrap py-2 pl-3 pr-4 text-[#4a584a] sm:pr-5">{c.phone ?? ''}</td>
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
