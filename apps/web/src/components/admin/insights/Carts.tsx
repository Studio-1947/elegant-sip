import { quietButton } from '../adminUi'
import { useCan } from '../permissions'
import type { InsightsCarts } from './api'
import Funnel from './charts/Funnel'
import { change, count, formatINR, shortDay } from './format'
import { cartStagesTable, teasLeftBehindTable } from './csv'
import { Actions, Banner, Card, CsvButton, Kpi } from './ui'

/* ────────────────────────────────────────────────────────────────────────────
 * Insights Carts: what shoppers put in a cart and left behind, and where in
 * checkout they stopped. Figures come from GET /admin/insights/carts; the
 * Carts tab has each cart.
 * ──────────────────────────────────────────────────────────────────────────── */

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

export default function Carts({ data, filtered, onOpenCarts }: { data: InsightsCarts; filtered: boolean; onOpenCarts: () => void }) {
  const can = useCan()
  const { current: now, previous: before, period, window: kept, meta } = data
  const days = period.days
  const stages = [
    { label: 'Before checkout', value: now.leftBeforeCheckout, note: 'Never opened checkout' },
    { label: 'At checkout', value: now.leftAtCheckout, note: 'Opened checkout, placed no order' },
    { label: 'At payment', value: now.leftAtPayment, note: 'Placed an order, never paid' },
  ]
  const tallestStage = Math.max(0, ...stages.map((s) => s.value))
  const topTea = Math.max(0, ...data.teas.map((t) => t.carts))
  const compare = (a: number, b: number | undefined) => (b === undefined ? undefined : change(a, b))

  return (
    <div>
      {meta.demoCarts > 0 && (
        <Banner tone="warn">
          <b>Demo carts are included.</b> This database holds {count(meta.demoCarts)} made-up carts from the local demo seed. Remove them with <code className="font-mono text-xs">npm run db:seed:demo -- --remove</code>.
        </Banner>
      )}
      {kept.beforeKept ? (
        <Banner>
          Carts are kept for {kept.keptDays} days, so the oldest is from {shortDay(kept.keptSince)}. This period is older than that, so there are no carts to show.
        </Banner>
      ) : kept.clipped && kept.keptSince > period.from ? (
        <Banner>
          Carts are kept for {kept.keptDays} days, so this covers carts started from {shortDay(kept.keptSince)} to {shortDay(period.to)}, not the whole period.
        </Banner>
      ) : null}
      {filtered && <Banner>Carts carry no source, address or category, so the filters above do not apply here.</Banner>}
      {!kept.beforeKept && now.carts === 0 && <Banner>No carts were started between {shortDay(period.from)} and {shortDay(period.to)}.</Banner>}
      {meta.smallSample && (
        <Banner tone="warn">
          Only {count(now.carts)} cart{now.carts === 1 ? '' : 's'} in this period. With fewer than {meta.smallSampleBelow}, the shares below are too small to draw conclusions from.
        </Banner>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi index={0} label="Carts started" value={count(now.carts)} c={compare(now.carts, before?.carts)} days={days} hint={before ? undefined : 'No comparison: earlier carts are gone'} />
        <Kpi index={1} label="Left behind" value={count(now.leftBehind)} c={compare(now.leftBehind, before?.leftBehind)} goodWhenUp={false} days={days} hint={`${pct(now.leftBehind, now.carts)}% of carts`} />
        <Kpi index={2} label="Value left behind" value={formatINR(now.leftBehindValue)} days={days} hint={now.leftBehind ? `About ${formatINR(Math.round(now.leftBehindValue / now.leftBehind))} a cart` : undefined} />
        <Kpi index={3} label="Carts paid for" value={`${pct(now.paid, now.carts)}%`} days={days} hint={`${count(now.paid)} carts, ${formatINR(now.paidValue)}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title="From cart to payment"
          note={`Carts started in the period. A cart is left behind after ${kept.abandonedAfterMinutes} minutes untouched without an order, or when its order is never paid, as on the Carts tab.`}
          action={
            <Actions>
              {can('carts.view') && (
                <button onClick={onOpenCarts} className={quietButton}>
                  Open the Carts tab
                </button>
              )}
              <CsvButton what="cart stages" table={cartStagesTable(data)} filters={period} />
            </Actions>
          }
        >
          {now.carts === 0 ? (
            <p className="text-sm text-[#4a584a]">No carts to show.</p>
          ) : (
            <>
              <Funnel
                steps={[
                  { label: 'Carts with something in them', value: now.carts },
                  { label: 'Reached checkout', value: now.checkout },
                  { label: 'Placed an order', value: now.ordered },
                  { label: 'Paid', value: now.paid },
                ]}
              />
              <h3 className="mt-6 text-xs font-bold text-[#1b261b]">Where carts were left</h3>
              <ul className="mt-2 space-y-2.5">
                {stages.map((s) => (
                  <li key={s.label} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
                    <span>
                      <span className="block text-[#1b261b]">{s.label}</span>
                      <span className="block text-[11px] text-[#4a584a]">{s.note}</span>
                    </span>
                    <span className="h-2.5 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
                      <span className="block h-full rounded-r bg-amber-500/80" style={{ width: `${tallestStage ? Math.max(s.value ? 2 : 0, (s.value / tallestStage) * 100) : 0}%` }} />
                    </span>
                    <span className="text-right tabular-nums">
                      <b className="font-semibold text-[#1b261b]">{count(s.value)}</b>
                      <span className="ml-1.5 text-xs text-[#4a584a]">{pct(s.value, now.leftBehind)}%</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-[#4a584a]">
                {count(now.signedInLeftBehind)} of the {count(now.leftBehind)} carts left behind belong to a signed-in shopper. {now.active > 0 && `${count(now.active)} are still in use.`}
              </p>
            </>
          )}
        </Card>

        <Card
          className="lg:col-span-5"
          title="Teas left behind"
          note="In carts left behind, by how many carts held them. Value is at the price when the cart last changed."
          action={<CsvButton what="teas left behind" table={teasLeftBehindTable(data)} filters={period} />}
        >
          {data.teas.length === 0 ? (
            <p className="text-sm text-[#4a584a]">No carts left behind in this period.</p>
          ) : (
            <ol className="space-y-3">
              {data.teas.map((t) => (
                <li key={t.slug}>
                  <div className="flex flex-col gap-x-3 text-sm sm:flex-row sm:items-baseline sm:justify-between">
                    <span className="min-w-0 truncate text-[#1b261b]">{t.name}</span>
                    <span className="shrink-0 tabular-nums text-[#4a584a]">
                      <b className="font-semibold text-[#1b261b]">{count(t.carts)} carts</b>
                      <span className="ml-2 text-xs">
                        {count(t.units)} packs, {formatINR(t.value)}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
                    <div className="h-full rounded-r bg-[#8bb56e]" style={{ width: `${topTea ? Math.max(2, (t.carts / topTea) * 100) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  )
}
