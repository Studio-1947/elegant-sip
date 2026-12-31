import { count } from '../format'

/* Stages as bars against the first, each with its share of the stage before. */

export interface FunnelStep {
  label: string
  value: number
}

export default function Funnel({ steps }: { steps: FunnelStep[] }) {
  const first = steps[0]?.value ?? 0
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].value : 0
        const share = i && prev ? Math.round((s.value / prev) * 100) : null
        return (
          <li key={s.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-[#1b261b]">{s.label}</span>
              <span className="tabular-nums text-[#4a584a]">
                <b className="font-semibold text-[#1b261b]">{count(s.value)}</b>
                {share !== null && <span className="ml-2 text-xs">{share}% of previous</span>}
              </span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-r bg-[#1b261b]/[0.05]">
              <div className="h-full rounded-r bg-[#8bb56e]" style={{ width: `${first ? Math.max(s.value ? 1.5 : 0, (s.value / first) * 100) : 0}%` }} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}
