import { useState } from 'react'
import { PRESETS, presetOf, rangeFor, type Preset } from '../dateRanges'
import { quietButton } from '../adminUi'
import type { FilterOptions, InsightsFilters } from './api'
import { shortDay } from './format'

/*
 * One row of filters: the period (a preset, or custom dates), then category,
 * source and state. Active filters show as removable chips below. Everything
 * writes to the URL through `onChange`.
 */

const control = 'h-9 w-full rounded-lg border border-[#1b261b]/12 bg-white px-3 text-sm text-[#1b261b] outline-none transition focus:border-[#8bb56e] focus:ring-2 focus:ring-[#8bb56e]/30 sm:w-auto sm:max-w-[11rem]'

export default function FilterBar({ state, options, onChange }: { state: InsightsFilters; options: FilterOptions | null; onChange: (change: Partial<InsightsFilters>) => void }) {
  const preset = presetOf(state)
  // "Custom dates" chosen while a preset still applies: show the date boxes until a range is applied.
  const [picking, setPicking] = useState(false)
  // On phones, category, source and state fold behind a Filters button until needed.
  const [moreOpen, setMoreOpen] = useState(false)
  const showDates = preset === 'custom' || picking
  // The typed dates, reset whenever the applied range changes (a preset, back button or edited URL).
  const [edit, setEdit] = useState({ for: `${state.from}|${state.to}`, from: state.from, to: state.to })
  const draft = edit.for === `${state.from}|${state.to}` ? edit : { from: state.from, to: state.to }
  const setDraft = (next: Partial<{ from: string; to: string }>) => setEdit({ for: `${state.from}|${state.to}`, ...draft, ...next })
  const draftValid = draft.from && draft.to && draft.from <= draft.to
  const draftChanged = draft.from !== state.from || draft.to !== state.to
  const sourceLabel = (key: string) => options?.sources.find((s) => s.key === key)?.label ?? key

  const choosePeriod = (value: Preset) => {
    if (value === 'custom') return setPicking(true)
    setPicking(false)
    onChange(rangeFor(value))
  }

  const chips: { key: 'category' | 'source' | 'state'; label: string }[] = []
  if (state.category) chips.push({ key: 'category', label: `Category: ${state.category}` })
  if (state.source) chips.push({ key: 'source', label: `Source: ${sourceLabel(state.source)}` })
  if (state.state) chips.push({ key: 'state', label: `State: ${state.state}` })

  const active = [state.category, state.source, state.state].filter(Boolean).length
  const more = `order-2 sm:order-none ${moreOpen ? '' : 'hidden sm:block'}`

  return (
    <div className="mb-5">
      <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <select value={showDates ? 'custom' : preset} onChange={(e) => choosePeriod(e.target.value as Preset)} aria-label="Period" className={`${control} font-semibold`}>
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
          <option value="custom">Custom dates</option>
        </select>
        {showDates && (
          <>
            <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ from: e.target.value })} aria-label="From" className={`${control} order-1 sm:order-none`} />
            <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ to: e.target.value })} aria-label="To" className={`${control} order-1 sm:order-none`} />
            {draftChanged && (
              <button
                disabled={!draftValid}
                onClick={() => {
                  setPicking(false)
                  onChange({ from: draft.from, to: draft.to })
                }}
                className={`${quietButton} order-1 col-span-2 h-9 !py-0 sm:order-none`}
              >
                Apply
              </button>
            )}
          </>
        )}
        <button onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} className={`${quietButton} h-9 !py-0 sm:hidden`}>
          Filters{active ? ` (${active})` : ''}
          <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${moreOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <span className="mx-1 hidden h-6 w-px bg-[#1b261b]/10 sm:block" aria-hidden="true" />
        <select value={state.category ?? ''} onChange={(e) => onChange({ category: e.target.value || undefined })} aria-label="Category" className={`${control} ${more}`}>
          <option value="">All categories</option>
          {options?.categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={state.source ?? ''} onChange={(e) => onChange({ source: e.target.value || undefined })} aria-label="Source" className={`${control} ${more}`}>
          <option value="">All sources</option>
          {options?.sources.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={state.state ?? ''} onChange={(e) => onChange({ state: e.target.value || undefined })} aria-label="State" className={`${control} col-span-2 ${more}`}>
          <option value="">All states</option>
          {options?.states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {!showDates && (
          <span className="order-3 col-span-2 text-xs text-[#4a584a] sm:order-none sm:ml-auto">
            {shortDay(state.from)} to {shortDay(state.to)}
          </span>
        )}
      </div>

      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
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
      )}
    </div>
  )
}
