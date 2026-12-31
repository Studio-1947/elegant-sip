import { useEffect, useState } from 'react'
import { canonicalState, type IndianState } from '@elegantsip/shared/indianStates'

/*
 * India by state, shaded by a value. The outline file is the free India SVG
 * from simplemaps.com, saved as apps/web/public/maps/india.svg and fetched only
 * when this view opens. Only each region's path data and name are read from
 * it; none of its markup is placed in the page.
 *
 * A region is matched by its name attribute (through the shared alias list),
 * or else by its id as an ISO 3166-2:IN code ("INAP", "IN-AP").
 */

export const MAP_URL = '/maps/india.svg'

const ISO: Record<string, IndianState> = {
  AN: 'Andaman and Nicobar Islands',
  AP: 'Andhra Pradesh',
  AR: 'Arunachal Pradesh',
  AS: 'Assam',
  BR: 'Bihar',
  CH: 'Chandigarh',
  CT: 'Chhattisgarh',
  CG: 'Chhattisgarh',
  DH: 'Dadra and Nagar Haveli and Daman and Diu',
  DN: 'Dadra and Nagar Haveli and Daman and Diu',
  DD: 'Dadra and Nagar Haveli and Daman and Diu',
  DL: 'Delhi',
  GA: 'Goa',
  GJ: 'Gujarat',
  HP: 'Himachal Pradesh',
  HR: 'Haryana',
  JH: 'Jharkhand',
  JK: 'Jammu and Kashmir',
  KA: 'Karnataka',
  KL: 'Kerala',
  LA: 'Ladakh',
  LD: 'Lakshadweep',
  MH: 'Maharashtra',
  ML: 'Meghalaya',
  MN: 'Manipur',
  MP: 'Madhya Pradesh',
  MZ: 'Mizoram',
  NL: 'Nagaland',
  OR: 'Odisha',
  OD: 'Odisha',
  PB: 'Punjab',
  PY: 'Puducherry',
  RJ: 'Rajasthan',
  SK: 'Sikkim',
  TG: 'Telangana',
  TS: 'Telangana',
  TN: 'Tamil Nadu',
  TR: 'Tripura',
  UP: 'Uttar Pradesh',
  UT: 'Uttarakhand',
  UK: 'Uttarakhand',
  WB: 'West Bengal',
}

interface Region {
  state: IndianState | null
  d: string
}
type Outline = { viewBox: string; regions: Region[] }
type Loaded = { status: 'ready'; outline: Outline } | { status: 'missing' }

function stateOf(el: Element): IndianState | null {
  for (const node of [el, el.parentElement]) {
    if (!node) continue
    const named = canonicalState(node.getAttribute('name') ?? node.getAttribute('title') ?? node.getAttribute('data-name'))
    if (named) return named
    const code = (node.getAttribute('id') ?? '').toUpperCase().replace(/^IN[-_]?/, '')
    if (ISO[code]) return ISO[code]
  }
  return null
}

/** The outline in a map file; anything that is not an SVG (a missing file served as the app page) counts as missing. */
export function parseOutline(text: string): Loaded {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (!text || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return { status: 'missing' }
  const width = parseFloat(root.getAttribute('width') ?? '')
  const height = parseFloat(root.getAttribute('height') ?? '')
  const viewBox = root.getAttribute('viewBox') ?? (width && height ? `0 0 ${width} ${height}` : '0 0 1000 1000')
  const regions = [...doc.querySelectorAll('path')].map((p) => ({ state: stateOf(p), d: p.getAttribute('d') ?? '' })).filter((r) => r.d)
  return regions.length ? { status: 'ready', outline: { viewBox, regions } } : { status: 'missing' }
}

/** Reads the outline once per page load. */
let pending: Promise<Loaded> | null = null
function loadOutline(): Promise<Loaded> {
  pending ??= fetch(MAP_URL)
    .then(async (res) => parseOutline(res.ok ? await res.text() : ''))
    .catch(() => ({ status: 'missing' }) as const)
  return pending
}

/* Sequential, one hue light to dark (brand green); no orders is a neutral. */
export const RAMP = ['#e1ecd8', '#bcd6a6', '#8bb56e', '#5f8f45', '#3a6328']
export const NONE = '#f1f3ee'
export const shade = (value: number, max: number) => (value <= 0 || max <= 0 ? NONE : RAMP[Math.min(RAMP.length - 1, Math.floor((value / max) * RAMP.length))])

export default function IndiaMap({
  values,
  selected,
  onPick,
  describe,
}: {
  values: Map<string, number>
  selected?: string
  onPick: (state: IndianState) => void
  describe: (state: IndianState) => string
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [hover, setHover] = useState<{
    state: IndianState
    x: number
    y: number
  } | null>(null)
  useEffect(() => {
    let live = true
    void loadOutline().then((l) => live && setLoaded(l))
    return () => {
      live = false
    }
  }, [])

  if (!loaded) return <div className="aspect-[4/5] w-full animate-pulse rounded-xl bg-[#1b261b]/[0.04]" />
  if (loaded.status === 'missing')
    return (
      <div className="rounded-xl border border-dashed border-[#1b261b]/20 p-4 text-sm text-[#4a584a]">
        <p className="font-semibold text-[#1b261b]">The India map file is not in place yet.</p>
        <p className="mt-1">
          Download the free India SVG from simplemaps.com and save it as <code className="font-mono text-xs">apps/web/public/maps/india.svg</code>. Until then the state list shows the same figures.
        </p>
      </div>
    )

  const max = Math.max(0, ...values.values())
  const { outline } = loaded
  return (
    <div className="relative" onPointerLeave={() => setHover(null)}>
      {/* The state list beside the map carries the same figures and choices for keyboards and screen readers. */}
      <svg viewBox={outline.viewBox} className="block h-auto max-h-[34rem] w-full" aria-hidden="true">
        {outline.regions.map((r, i) => {
          const value = r.state ? (values.get(r.state) ?? 0) : 0
          const isSelected = !!r.state && r.state === selected
          return (
            <path
              key={i}
              d={r.d}
              fill={shade(value, max)}
              stroke={isSelected ? '#1b261b' : '#ffffff'}
              strokeWidth={isSelected ? 2.5 : 0.8}
              vectorEffect="non-scaling-stroke"
              className={r.state ? 'cursor-pointer transition-opacity hover:opacity-80' : ''}
              onPointerMove={(e) => {
                if (!r.state) return
                const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()
                setHover({
                  state: r.state,
                  x: ((e.clientX - box.left) / box.width) * 100,
                  y: ((e.clientY - box.top) / box.height) * 100,
                })
              }}
              onClick={() => r.state && onPick(r.state)}
            />
          )
        })}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 min-w-[10rem] rounded-xl bg-white px-3 py-2 text-xs shadow-[0_10px_30px_-12px_rgba(15,22,15,0.45)] ring-1 ring-[#1b261b]/10"
          style={{
            left: `${hover.x}%`,
            top: `${hover.y}%`,
            transform: `translate(${hover.x > 55 ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
          }}
        >
          <p className="font-semibold text-[#1b261b]">{hover.state}</p>
          <p className="tabular-nums text-[#4a584a]">{describe(hover.state)}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[#4a584a]">
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="inline-block h-2.5 w-4 rounded-sm ring-1 ring-[#1b261b]/10" style={{ background: NONE }} />
          No orders
        </span>
        <span className="inline-flex items-center gap-1.5">
          Less
          {RAMP.map((c) => (
            <i key={c} aria-hidden="true" className="inline-block h-2.5 w-4 rounded-sm" style={{ background: c }} />
          ))}
          More revenue
        </span>
        <span className="ml-auto">
          Map:{' '}
          <a href="https://simplemaps.com" target="_blank" rel="noreferrer noopener" className="underline hover:text-[#1b261b]">
            simplemaps.com
          </a>
        </span>
      </div>
    </div>
  )
}
