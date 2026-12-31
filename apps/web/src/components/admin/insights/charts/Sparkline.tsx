/* A tiny trend line for a KPI tile. Decorative: the tile states the figure in words. */

export default function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const max = Math.max(1, ...values)
  const w = 120
  const h = 28
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="mt-2 block h-7 w-full" preserveAspectRatio="none">
      <path d={d} fill="none" stroke="#8bb56e" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
