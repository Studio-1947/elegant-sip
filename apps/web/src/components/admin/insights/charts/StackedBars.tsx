import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { shortDay } from '../format'

/*
 * One stacked bar per day. Hover or the arrow keys read out a day, source by
 * source; a legend names every colour, and the figures are also in an
 * offscreen table. Gaps and rounded tops are drawn only when bars are wide
 * enough to carry them.
 */

const PAD = { top: 12, right: 8, bottom: 26, left: 52 }

export interface StackSeries {
  key: string
  label: string
  color: string
  values: number[]
}

function niceMax(max: number) {
  if (max <= 0) return 1
  const step = Math.pow(10, Math.floor(Math.log10(max)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= max) return m * step
  return 10 * step
}

/** A rectangle whose top corners are rounded by r. */
const roundedTop = (x: number, y: number, w: number, h: number, r: number) =>
  r <= 0 ? `M${x},${y}h${w}v${h}h${-w}Z` : `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`

export default function StackedBars({
  days,
  series,
  format,
  axisFormat,
  label,
}: {
  days: string[]
  series: StackSeries[]
  format: (n: number) => string
  axisFormat: (n: number) => string
  label: string
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(800)
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const H = W < 520 ? 200 : 240
  const n = days.length
  const totals = days.map((_, i) => series.reduce((a, s) => a + s.values[i], 0))
  const top = niceMax(Math.max(0, ...totals))
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const slot = n ? plotW / n : plotW
  const roomy = slot >= 6
  const gap = roomy ? 2 : 0
  const barW = Math.max(1, slot - gap)
  const y = (v: number) => PAD.top + (1 - v / top) * plotH
  const ticks = [0, 0.5, 1].map((t) => t * top)
  const labelDays = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : days.map((_, i) => i)

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - rect.left) / rect.width) * W
    setActive(Math.min(n - 1, Math.max(0, Math.floor((px - PAD.left) / slot))))
  }
  const key = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') setActive((i) => Math.min(n - 1, (i ?? -1) + 1))
    else if (event.key === 'ArrowLeft') setActive((i) => Math.max(0, (i ?? n) - 1))
    else if (event.key === 'Escape') setActive(null)
    else return
    event.preventDefault()
  }

  const left = active === null ? 0 : ((PAD.left + (active + 0.5) * slot) / W) * 100
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4a584a]" aria-label="Legend">
        {series.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div ref={box} className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full touch-none overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-[#8bb56e]"
          role="img"
          aria-labelledby={`${id}-t`}
          tabIndex={0}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
          onKeyDown={key}
          onBlur={() => setActive(null)}
        >
          <title id={`${id}-t`}>{`${label} by day and source. Use the arrow keys to read each day.`}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#1b261b" strokeOpacity={t === 0 ? 0.18 : 0.07} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#4a584a">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {labelDays.map((i) => (
            <text key={i} x={PAD.left + (i + 0.5) * slot} y={H - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="11" fill="#4a584a">
              {shortDay(days[i])}
            </text>
          ))}
          {days.map((day, i) => {
            const x = PAD.left + i * slot + gap / 2
            let base = 0
            const drawn = series.filter((s) => s.values[i] > 0)
            return (
              <g key={day} opacity={active === null || active === i ? 1 : 0.45}>
                {drawn.map((s, j) => {
                  const y0 = y(base)
                  base += s.values[i]
                  const y1 = y(base)
                  // The 2px surface gap comes off the segment's top edge, except for the topmost.
                  const isTop = j === drawn.length - 1
                  const h = Math.max(0.5, y0 - y1 - (roomy && !isTop ? 2 : 0))
                  const r = roomy && isTop ? Math.min(4, barW / 2, h) : 0
                  return <path key={s.key} d={roundedTop(x, y0 - h, barW, h, r)} fill={s.color} />
                })}
              </g>
            )
          })}
        </svg>
        {active !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 min-w-[12rem] rounded-xl bg-white px-3 py-2 text-xs shadow-[0_10px_30px_-12px_rgba(15,22,15,0.45)] ring-1 ring-[#1b261b]/10"
            style={{
              left: `${left}%`,
              transform: `translateX(${left > 60 ? 'calc(-100% - 10px)' : '10px'})`,
            }}
          >
            <p className="flex justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#4a584a]">
              <span>{shortDay(days[active])}</span>
              <span>{format(totals[active])}</span>
            </p>
            <ul className="mt-1 space-y-0.5">
              {series.map((s) => (
                <li key={s.key} className={`flex items-center justify-between gap-4 tabular-nums ${s.values[active] ? 'text-[#1b261b]' : 'text-[#4a584a]/70'}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <i aria-hidden="true" className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span>{format(s.values[active])}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>{label} by day and source</caption>
          <thead>
            <tr>
              <th>Day</th>
              {series.map((s) => (
                <th key={s.key}>{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d}>
                <td>{d}</td>
                {series.map((s) => (
                  <td key={s.key}>{format(s.values[i])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
