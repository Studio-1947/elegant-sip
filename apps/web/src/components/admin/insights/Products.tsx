import { Fragment, useMemo, useState } from 'react'
import { inputClass } from '../adminUi'
import type { InsightsFilters, InsightsProducts, ProductInsight } from './api'
import { change, count, formatINR, shortDay } from './format'
import { categoriesTable, packSizesTable, productsTable } from './csv'
import { Actions, Card, Chip, CsvButton, DataNotices, Kpi, Segmented } from './ui'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Products: which teas and packs sell, which are picking up or
 * slowing, and how long the stock lasts. Figures come from
 * GET /admin/insights/products.
 * ──────────────────────────────────────────────────────────────────────────── */

type Layout = 'ranking' | 'cards' | 'table'
type SortKey = 'revenue' | 'units' | 'orders' | 'momentum' | 'daysLeft' | 'name'
type Flag = 'rising' | 'falling' | 'small-base' | 'short' | 'sold-out' | 'unsold'

const SHORT_DAYS = 14
const GONE = 'No longer in the catalogue'

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'revenue', label: 'Revenue' },
  { value: 'units', label: 'Units' },
  { value: 'orders', label: 'Orders' },
  { value: 'momentum', label: 'Change in units' },
  { value: 'daysLeft', label: 'Days of stock left' },
  { value: 'name', label: 'Name' },
]

/** Values a sort reads; null always sorts last. */
const sortValue = (p: ProductInsight, key: SortKey): number | string | null =>
  key === 'momentum' ? p.changePercent : key === 'daysLeft' ? p.daysLeft : key === 'name' ? p.name.toLowerCase() : p[key]

const FLAG_TEST: Record<Flag, (p: ProductInsight) => boolean> = {
  rising: (p) => p.momentum === 'rising',
  falling: (p) => p.momentum === 'falling',
  'small-base': (p) => p.momentum === 'small-base',
  short: (p) => p.daysLeft !== null && p.daysLeft < SHORT_DAYS,
  'sold-out': (p) => p.soldOutPacks > 0,
  unsold: (p) => p.units === 0,
}

function MomentumBadge({ p, base }: { p: ProductInsight; base: number }) {
  if (p.momentum === 'small-base')
    return (
      <span title={`Under ${base} units in this period or the one before, too few to compare`} className="whitespace-nowrap text-xs text-[#4a584a]">
        Small base
      </span>
    )
  const style = p.momentum === 'rising' ? 'bg-[#8bb56e]/15 text-[#315b26]' : p.momentum === 'falling' ? 'bg-rose-50 text-rose-700' : 'bg-[#1b261b]/[0.05] text-[#4a584a]'
  const text = p.momentum === 'steady' ? 'Steady' : `${p.momentum === 'rising' ? 'Up' : 'Down'} ${Math.abs(p.changePercent ?? 0)}%`
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${style}`}>{text}</span>
}

function StockText({ p }: { p: ProductInsight }) {
  if (p.state === 'gone') return <span className="text-[#4a584a]">No longer sold</span>
  if (p.state === 'archived') return <span className="text-[#4a584a]">Archived</span>
  if (p.state === 'coming-soon') return <span className="text-[#4a584a]">Coming soon</span>
  if (p.soldOutPacks > 0)
    return (
      <span className="font-semibold text-rose-700">
        {p.soldOutPacks} pack{p.soldOutPacks === 1 ? '' : 's'} sold out
      </span>
    )
  if (p.daysLeft === null) return <span className="text-[#4a584a]">{count(p.stock ?? 0)} in stock, no recent sales</span>
  return (
    <span className={p.daysLeft < SHORT_DAYS ? 'font-semibold text-amber-700' : 'text-[#4a584a]'}>
      About {count(p.daysLeft)} day{p.daysLeft === 1 ? '' : 's'} left
    </span>
  )
}

function Thumb({ src }: { src: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg bg-[#1b261b]/[0.04] object-cover" />
  ) : (
    <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-lg bg-[#1b261b]/[0.06]" />
  )
}

function Variants({ p, window }: { p: ProductInsight; window: number }) {
  if (!p.variants.length) return <p className="text-xs text-[#4a584a]">No packs listed.</p>
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-[10px] font-mono uppercase tracking-[0.12em] text-[#4a584a]">
          <th className="py-1 pr-3 font-normal">Pack</th>
          <th className="py-1 pr-3 text-right font-normal">Units</th>
          <th className="py-1 pr-3 text-right font-normal">Revenue</th>
          <th className="py-1 pr-3 text-right font-normal">Stock</th>
          <th className="py-1 text-right font-normal" title={`At the last ${window} days' rate`}>
            Days left
          </th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {p.variants.map((v) => (
          <tr key={v.size} className="border-t border-[#1b261b]/[0.06]">
            <td className="py-1.5 pr-3 text-[#1b261b]">{v.size}</td>
            <td className="py-1.5 pr-3 text-right">{count(v.units)}</td>
            <td className="py-1.5 pr-3 text-right">{formatINR(v.revenue)}</td>
            <td className={`py-1.5 pr-3 text-right ${v.stock === 0 ? 'font-semibold text-rose-700' : ''}`}>{v.stock === null ? 'Not listed' : count(v.stock)}</td>
            <td className="py-1.5 text-right">{v.daysLeft !== null ? count(v.daysLeft) : p.state === 'on-sale' && v.stock !== null ? 'No recent sales' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Bar({ value, max, tone = 'bg-[#8bb56e]' }: { value: number; max: number; tone?: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
      <div className={`h-full rounded-r ${tone}`} style={{ width: `${max ? Math.max(value ? 1.5 : 0, (value / max) * 100) : 0}%` }} />
    </div>
  )
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '0%')

export default function Products({ data, filters, onFilter }: { data: InsightsProducts; filters: InsightsFilters; onFilter: (change: Partial<InsightsFilters>) => void }) {
  const { totals, meta, period } = data
  const [layout, setLayout] = useState<Layout>(() => (window.matchMedia?.('(max-width: 767px)').matches ? 'cards' : 'ranking'))
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('revenue')
  const [descending, setDescending] = useState(true)
  const [flags, setFlags] = useState<Set<Flag>>(new Set())
  const [open, setOpen] = useState<string | null>(null)

  const toggle = (f: Flag) =>
    setFlags((now) => {
      const next = new Set(now)
      if (next.has(f)) next.delete(f)
      else next.add(f)
      return next
    })

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    const momentum = (['rising', 'falling', 'small-base'] as Flag[]).filter((f) => flags.has(f))
    const stock = (['short', 'sold-out', 'unsold'] as Flag[]).filter((f) => flags.has(f))
    const list = data.products.filter(
      (p) =>
        (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) &&
        // Within a group any chip matches; across groups all must.
        (!momentum.length || momentum.some((f) => FLAG_TEST[f](p))) &&
        (!stock.length || stock.some((f) => FLAG_TEST[f](p))),
    )
    return list.sort((a, b) => {
      const x = sortValue(a, sort)
      const y = sortValue(b, sort)
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
      const order = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)
      return descending ? -order : order
    })
  }, [data.products, search, flags, sort, descending])

  const previousRevenue = data.products.reduce((a, p) => a + p.previousRevenue, 0)
  const previousUnits = data.products.reduce((a, p) => a + p.previousUnits, 0)
  const onSale = data.products.filter((p) => p.state === 'on-sale').length
  const topRevenue = Math.max(0, ...shown.map((p) => p.revenue))
  const days = period.days

  return (
    <div>
      <DataNotices
        demoOrders={meta.demoOrders}
        orders={totals.orders}
        smallSample={meta.smallSample}
        smallSampleBelow={meta.smallSampleBelow}
        empty={`No tea sold between ${shortDay(period.from)} and ${shortDay(period.to)} with these filters. Teas on sale are still listed below with their stock.`}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi index={0} label="Product revenue" value={formatINR(totals.revenue)} hint="Order lines, before discounts" c={change(totals.revenue, previousRevenue, previousUnits)} days={days} />
        <Kpi index={1} label="Units sold" value={count(totals.units)} c={change(totals.units, previousUnits)} days={days} />
        <Kpi index={2} label="Orders with these teas" value={count(totals.orders)} days={days} hint="Each order holding them, once" />
        <Kpi index={3} label="Teas sold" value={count(totals.productsSold)} hint={`${count(onSale)} on sale now`} days={days} />
      </div>

      <Card
        title="Teas"
        note={
          <>
            Order lines on paid orders, cancelled ones left out: before order discounts and without shipping or GST, so the total is below revenue on Overview. It matches top products in Reports.
            {filters.category && ' Only the chosen category\u2019s lines count.'} Days left use every sale in the last {meta.stockWindowDays} days.
          </>
        }
        action={
          <Actions>
            <Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'ranking', label: 'Ranking' }, { value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} />
            <CsvButton what="the teas listed" table={productsTable(shown)} filters={filters} />
          </Actions>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search teas or categories" aria-label="Search teas" className={`${inputClass} !mt-0 !py-2 text-sm`} />
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort by" className={`${inputClass} !mt-0 !py-2 pr-8 text-xs`}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                Sort by {s.label.toLowerCase()}
              </option>
            ))}
          </select>
          <button onClick={() => setDescending((d) => !d)} className="rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#1b261b] ring-1 ring-[#1b261b]/10 hover:ring-[#8bb56e]" aria-label={descending ? 'Highest first, switch to lowest first' : 'Lowest first, switch to highest first'}>
            {sort === 'name' ? (descending ? 'Z to A' : 'A to Z') : descending ? 'Highest first' : 'Lowest first'}
          </button>
        </div>
        <div className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
          <Chip on={flags.has('rising')} onClick={() => toggle('rising')}>Rising</Chip>
          <Chip on={flags.has('falling')} onClick={() => toggle('falling')}>Falling</Chip>
          <Chip on={flags.has('small-base')} onClick={() => toggle('small-base')}>Small base</Chip>
          <span aria-hidden="true" className="mx-1 w-px shrink-0 bg-[#1b261b]/10" />
          <Chip on={flags.has('short')} onClick={() => toggle('short')}>Under {SHORT_DAYS} days of stock</Chip>
          <Chip on={flags.has('sold-out')} onClick={() => toggle('sold-out')}>A pack sold out</Chip>
          <Chip on={flags.has('unsold')} onClick={() => toggle('unsold')}>No sales</Chip>
        </div>

        <p className="mb-2 text-xs text-[#4a584a]" aria-live="polite">
          {shown.length === data.products.length ? `${count(shown.length)} teas` : `${count(shown.length)} of ${count(data.products.length)} teas`}
        </p>

        {shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#4a584a]">No teas match. Clear the search or a chip to see more.</p>
        ) : layout === 'ranking' ? (
          <ol className="divide-y divide-[#1b261b]/[0.07]">
            {shown.map((p, i) => (
              <li key={p.slug}>
                <button onClick={() => setOpen(open === p.slug ? null : p.slug)} aria-expanded={open === p.slug} className="grid w-full grid-cols-[1.5rem_2.5rem_1fr] items-center gap-x-3 gap-y-1 py-3 text-left md:grid-cols-[1.5rem_2.5rem_minmax(10rem,1.3fr)_2fr_6rem_4rem_6.5rem]">
                  <span className="text-xs tabular-nums text-[#4a584a]">{i + 1}</span>
                  <Thumb src={p.imageSrc} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[#1b261b]">{p.name}</span>
                    <span className="block truncate text-xs text-[#4a584a]">
                      {p.category} · <StockText p={p} />
                    </span>
                  </span>
                  <span className="col-span-3 col-start-1 md:col-span-1 md:col-start-auto">
                    <Bar value={p.revenue} max={topRevenue} />
                  </span>
                  <span className="col-start-3 flex items-center justify-between gap-3 md:contents">
                    <span className="text-sm font-semibold tabular-nums text-[#1b261b] md:text-right">{formatINR(p.revenue)}</span>
                    <span className="text-xs tabular-nums text-[#4a584a] md:text-right">{count(p.units)} units</span>
                    <span className="md:text-right">
                      <MomentumBadge p={p} base={meta.momentumSmallBase} />
                    </span>
                  </span>
                </button>
                {open === p.slug && (
                  <div className="mb-3 rounded-xl bg-[#1b261b]/[0.03] p-3 md:ml-[4rem]">
                    <Variants p={p} window={meta.stockWindowDays} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        ) : layout === 'cards' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <article key={p.slug} className="flex min-w-0 flex-col rounded-xl border border-[#1b261b]/[0.08] p-3">
                <div className="flex items-start gap-3">
                  <Thumb src={p.imageSrc} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-[#1b261b]">{p.name}</h3>
                    <p className="truncate text-xs text-[#4a584a]">{p.category}</p>
                  </div>
                  <MomentumBadge p={p} base={meta.momentumSmallBase} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-[#4a584a]">Revenue</dt>
                    <dd className="font-semibold tabular-nums text-[#1b261b]">{formatINR(p.revenue)}</dd>
                  </div>
                  <div>
                    <dt className="text-[#4a584a]">Units</dt>
                    <dd className="font-semibold tabular-nums text-[#1b261b]">{count(p.units)}</dd>
                  </div>
                  <div>
                    <dt className="text-[#4a584a]">Share</dt>
                    <dd className="font-semibold tabular-nums text-[#1b261b]">{pct(p.revenue, totals.revenue)}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs">
                  <StockText p={p} />
                </p>
                <div className="mt-3 border-t border-[#1b261b]/[0.06] pt-2">
                  <Variants p={p} window={meta.stockWindowDays} />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="text-left text-[10px] font-mono uppercase tracking-[0.12em] text-[#4a584a]">
                  <th className="sticky left-0 z-10 bg-white py-2 pl-4 pr-3 font-normal sm:pl-5">Tea</th>
                  <th className="px-3 py-2 font-normal">Category</th>
                  <th className="px-3 py-2 text-right font-normal">Revenue</th>
                  <th className="px-3 py-2 text-right font-normal">Share</th>
                  <th className="px-3 py-2 text-right font-normal">Units</th>
                  <th className="px-3 py-2 text-right font-normal">Orders</th>
                  <th className="px-3 py-2 font-normal">Change</th>
                  <th className="py-2 pl-3 pr-4 font-normal sm:pr-5">Stock</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {shown.map((p) => (
                  <Fragment key={p.slug}>
                    <tr className="border-t border-[#1b261b]/[0.07]">
                      <th scope="row" className="sticky left-0 z-10 max-w-[12rem] bg-white py-2 pl-4 pr-3 text-left font-semibold text-[#1b261b] sm:pl-5">
                        <button onClick={() => setOpen(open === p.slug ? null : p.slug)} aria-expanded={open === p.slug} className="block max-w-full truncate text-left hover:underline">
                          {p.name}
                        </button>
                      </th>
                      <td className="whitespace-nowrap px-3 py-2 text-[#4a584a]">{p.category}</td>
                      <td className="px-3 py-2 text-right">{formatINR(p.revenue)}</td>
                      <td className="px-3 py-2 text-right text-[#4a584a]">{pct(p.revenue, totals.revenue)}</td>
                      <td className="px-3 py-2 text-right">{count(p.units)}</td>
                      <td className="px-3 py-2 text-right">{count(p.orders)}</td>
                      <td className="px-3 py-2">
                        <MomentumBadge p={p} base={meta.momentumSmallBase} />
                      </td>
                      <td className="whitespace-nowrap py-2 pl-3 pr-4 text-xs sm:pr-5">
                        <StockText p={p} />
                      </td>
                    </tr>
                    {open === p.slug && (
                      <tr>
                        <td colSpan={8} className="bg-[#1b261b]/[0.03] px-4 py-3 sm:px-5">
                          <Variants p={p} window={meta.stockWindowDays} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Category mix" action={<CsvButton what="category mix" table={categoriesTable(data)} filters={filters} />} note={filters.category ? 'Showing one category. Clear the category filter to compare them.' : 'Share of product revenue. Choose a category to filter every view by it.'}>
          {data.categories.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No sales in this period.</p>
          ) : (
            <ul className="space-y-3">
              {data.categories.map((c) => {
                const pickable = !filters.category && c.category !== GONE
                const body = (
                  <>
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate text-[#1b261b]">{c.category}</span>
                      <span className="shrink-0 tabular-nums text-[#4a584a]">
                        <b className="font-semibold text-[#1b261b]">{formatINR(c.revenue)}</b>
                        <span className="ml-2 text-xs">
                          {pct(c.revenue, totals.revenue)}, {count(c.units)} units
                        </span>
                      </span>
                    </span>
                    <span className="mt-1 block">
                      <Bar value={c.revenue} max={data.categories[0].revenue} />
                    </span>
                  </>
                )
                return (
                  <li key={c.category}>
                    {pickable ? (
                      <button onClick={() => onFilter({ category: c.category })} className="block w-full rounded-lg text-left hover:bg-[#1b261b]/[0.03]" aria-label={`Filter by ${c.category}`}>
                        {body}
                      </button>
                    ) : (
                      body
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <Card title="Pack sizes" action={<CsvButton what="pack sizes" table={packSizesTable(data)} filters={filters} />} note="Units sold by pack. An order counts once per size, however many teas it holds in that size.">
          {data.packSizes.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No sales in this period.</p>
          ) : (
            <ul className="space-y-3">
              {data.packSizes.map((s) => (
                <li key={s.size}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-[#1b261b]">{s.size}</span>
                    <span className="tabular-nums text-[#4a584a]">
                      <b className="font-semibold text-[#1b261b]">{count(s.units)} units</b>
                      <span className="ml-2 text-xs">
                        {pct(s.units, totals.units)}, {formatINR(s.revenue)}, {count(s.orders)} orders
                      </span>
                    </span>
                  </div>
                  <div className="mt-1">
                    <Bar value={s.units} max={data.packSizes[0].units} tone="bg-[#4a7333]" />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
