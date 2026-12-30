import { useState } from 'react'
import { PRESETS, presetOf, rangeFor } from '../dateRanges'
import { inputClass, quietButton } from '../adminUi'
import type { FilterOptions } from './api'
import type { InsightsUrlState } from './useInsightsUrl'
import { shortDay } from './format'

/*
 * Period presets, a custom range, and dropdowns for category, source and
 * state. Active filters show as removable chips. Everything writes to the URL
 * through `onChange`.
 */

const selectClass = `${inputClass} !mt-0 !py-2 pr-8 text-xs`

export default function FilterBar({
  state,
  options,
  onChange,
}: {
  state: InsightsUrlState
  options: FilterOptions | null
  onChange: (change: Partial<InsightsUrlState>) => void
}) {
  const preset = presetOf(state)
  // The typed dates, reset whenever the applied range changes (a preset, back button or edited URL).
  const [edit, setEdit] = useState({ for: `${state.from}|${state.to}`, from: state.from, to: state.to })
  const draft = edit.for === `${state.from}|${state.to}` ? edit : { from: state.from, to: state.to }
  const setDraft = (next: (d: { from: string; to: string }) => { from: string; to: string }) => setEdit({ for: `${state.from}|${state.to}`, ...next(draft) })
  const draftValid = draft.from && draft.to && draft.from <= draft.to
  const sourceLabel = (key: string) => options?.sources.find((s) => s.key === key)?.label ?? key

  const chips: { key: 'category' | 'source' | 'state'; label: string }[] = []
  if (state.category) chips.push({ key: 'category', label: `Category: ${state.category}` })
  if (state.source) chips.push({ key: 'source', label: `Source: ${sourceLabel(state.source)}` })
  if (state.state) chips.push({ key: 'state', label: `State: ${state.state}` })

  return (
    <div className="mb-5 space-y-3">
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Period">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            onClick={() => onChange(rangeFor(p.value))}
            aria-pressed={preset === p.value}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition ${preset === p.value ? 'bg-[#1b261b] text-white' : 'bg-white text-[#4a584a] ring-1 ring-[#1b261b]/10 hover:ring-[#8bb56e]'}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#1b261b]/[0.08] bg-white p-3 md:grid-cols-[auto_auto_auto_1fr_1fr_1fr] md:items-end">
        <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a]">
          From
          <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className={`${selectClass} mt-1`} />
        </label>
        <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a]">
          To
          <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className={`${selectClass} mt-1`} />
        </label>
        <button
          disabled={!draftValid || (draft.from === state.from && draft.to === state.to)}
          onClick={() => onChange({ from: draft.from, to: draft.to })}
          className={`${quietButton} col-span-2 md:col-span-1`}
        >
          Apply dates
        </button>
        <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a]">
          Category
          <select value={state.category ?? ''} onChange={(e) => onChange({ category: e.target.value || undefined })} className={`${selectClass} mt-1`}>
            <option value="">All categories</option>
            {options?.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a]">
          Source
          <select value={state.source ?? ''} onChange={(e) => onChange({ source: e.target.value || undefined })} className={`${selectClass} mt-1`}>
            <option value="">All sources</option>
            {options?.sources.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a] md:col-span-1">
          State
          <select value={state.state ?? ''} onChange={(e) => onChange({ state: e.target.value || undefined })} className={`${selectClass} mt-1`}>
            <option value="">All states</option>
            {options?.states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#4a584a]">
          {shortDay(state.from)} to {shortDay(state.to)}
          {preset === 'custom' ? '' : `, ${PRESETS.find((p) => p.value === preset)?.label.toLowerCase()}`}
        </span>
        {chips.map((c) => (
          <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-[#8bb56e]/15 py-1 pl-3 pr-1 font-semibold text-[#315b26]">
            {c.label}
            <button onClick={() => onChange({ [c.key]: undefined })} aria-label={`Remove ${c.label}`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-[#8bb56e]/30">
              ×
            </button>
          </span>
        ))}
        {chips.length > 1 && (
          <button onClick={() => onChange({ category: undefined, source: undefined, state: undefined })} className="font-semibold text-[#4a7333] hover:underline">
            Clear all
          </button>
        )}
      </div>
    </div>
  )
}
