import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '../../lib/router'
import type { InsightsView } from './insights/useInsightsUrl'

/* ────────────────────────────────────────────────────────────────────────────
 * The admin's left-hand navigation. Fixed on large screens; on smaller ones it
 * slides in over the page from the menu button in the top bar. Sections the
 * signed-in role cannot use are left out by the caller.
 * ──────────────────────────────────────────────────────────────────────────── */

export type Section = 'orders' | 'insights' | 'returns' | 'products' | 'inventory' | 'customers' | 'carts' | 'reports' | 'reviews' | 'gardens' | 'messages' | 'settings'

export const SECTION_LABEL: Record<Section, string> = {
  orders: 'Orders',
  insights: 'Insights',
  returns: 'Returns',
  products: 'Products',
  inventory: 'Inventory',
  customers: 'Customers',
  carts: 'Carts',
  reports: 'Reports',
  reviews: 'Reviews',
  gardens: 'Gardens',
  messages: 'Messages',
  settings: 'Settings',
}

export const INSIGHTS_VIEWS: { value: InsightsView; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'products', label: 'Products' },
  { value: 'customers', label: 'Customers' },
  { value: 'sources', label: 'Sources' },
  { value: 'geography', label: 'Geography' },
  { value: 'carts', label: 'Carts' },
]

const GROUPS: { label?: string; items: Section[] }[] = [
  { items: ['orders', 'returns', 'insights', 'reports'] },
  { label: 'Catalogue', items: ['products', 'inventory', 'gardens', 'reviews'] },
  { label: 'Shoppers', items: ['customers', 'carts', 'messages'] },
]

/* Simple line icons, 20px, drawn on a 24-unit grid. */
const ICON: Record<Section, ReactNode> = {
  orders: <path d="M6 3h12l1 4H5l1-4ZM5 7h14v13H5V7Zm4 4h6" />,
  returns: <path d="M9 7 5 11l4 4M5 11h10a4 4 0 0 1 0 8h-3" />,
  insights: <path d="M4 20V10m6 10V4m6 16v-7m4 7H2" />,
  reports: <path d="M7 3h7l4 4v14H7V3Zm7 0v4h4M10 12h5m-5 4h5" />,
  products: <path d="M12 3 4 7v10l8 4 8-4V7l-8-4ZM4 7l8 4 8-4m-8 4v10" />,
  inventory: <path d="M4 5h16v4H4V5Zm1 4h14v10H5V9Zm5 4h4" />,
  gardens: <path d="M12 21V11m0 0C12 6 8 4 4 4c0 5 3 7 8 7Zm0 0c0-4 3-6 8-6 0 4-3 6-8 6Z" />,
  reviews: <path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.3 7.2 18.9l.9-5.4-3.9-3.8 5.4-.8L12 4Z" />,
  customers: <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.3 2.7-6 6-6s6 2.7 6 6m1-9a3 3 0 1 0-1-5.8M17 14c2.4.5 4 2.9 4 6" />,
  carts: <path d="M3 4h2l2.4 11h10.2L20 8H6.2M10 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm7 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />,
  messages: <path d="M4 5h16v11H9l-5 4V5Z" />,
  settings: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" />,
}

function Icon({ section }: { section: Section }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON[section]}
    </svg>
  )
}

/** The two buttons under the signed-in name: back to the shop, and sign out. */
const footButton = 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1b261b]/12 bg-white px-2 py-2 text-xs font-semibold text-[#1b261b] transition hover:border-[#8bb56e] hover:bg-[#8bb56e]/10'

function Logo() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-8 bg-[#1b261b]"
      style={{
        aspectRatio: '5508 / 1921',
        WebkitMaskImage: 'url(/weblogo.svg)',
        maskImage: 'url(/weblogo.svg)',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
      }}
    />
  )
}

export default function Sidebar({
  section,
  insightsView,
  allowed,
  badges,
  open,
  onClose,
  onSection,
  onInsightsView,
  user,
  onSignOut,
}: {
  section: Section
  insightsView: InsightsView
  allowed: (s: Section) => boolean
  badges: Partial<Record<Section, number>>
  open: boolean
  onClose: () => void
  onSection: (s: Section) => void
  onInsightsView: (v: InsightsView) => void
  user: { name: string; role: string }
  onSignOut: () => void
}) {
  // Escape closes the slide-out menu on smaller screens.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Insights' views can be folded away by clicking Insights again while it is open.
  const [folded, setFolded] = useState(false)

  const go = (s: Section) => {
    onSection(s)
    onClose()
  }

  const item = (s: Section) => {
    const active = section === s
    const expanded = s === 'insights' && active && !folded
    const choose = () => {
      if (s === 'insights' && active) return setFolded((f) => !f)
      if (s === 'insights') setFolded(false)
      go(s)
    }
    const badge = badges[s] ?? 0
    return (
      <li key={s}>
        <button
          onClick={choose}
          aria-current={active ? 'page' : undefined}
          aria-expanded={s === 'insights' ? expanded : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors ${active ? 'bg-[#1b261b] font-semibold text-white' : 'text-[#4a584a] hover:bg-[#1b261b]/[0.05] hover:text-[#1b261b]'}`}
        >
          <Icon section={s} />
          <span className="flex-1 text-left">{SECTION_LABEL[s]}</span>
          {badge > 0 && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-[#8bb56e]/20 text-[#315b26]'}`}>{badge > 99 ? '99+' : badge}</span>}
          {s === 'insights' && (
            // Points down while the views are listed below, right while they are folded away.
            <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-90' : 'opacity-60'}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
          )}
        </button>
        {expanded && (
          <ul className="mb-1 ml-[1.375rem] mt-1 space-y-0.5 border-l border-[#1b261b]/10 pl-3">
            {INSIGHTS_VIEWS.map((v) => (
              <li key={v.value}>
                <button
                  onClick={() => {
                    onInsightsView(v.value)
                    onClose()
                  }}
                  aria-current={insightsView === v.value ? 'page' : undefined}
                  className={`w-full rounded-md px-3 py-[0.1875rem] text-left text-[13px] transition-colors ${insightsView === v.value ? 'bg-[#8bb56e]/15 font-semibold text-[#315b26]' : 'text-[#4a584a] hover:text-[#1b261b]'}`}
                >
                  {v.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-[#1b261b]/30 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#1b261b]/[0.08] bg-white transition-transform duration-200 motion-reduce:transition-none lg:z-30 lg:w-60 lg:translate-x-0 ${open ? 'translate-x-0 shadow-xl' : '-translate-x-full'}`}
        aria-label="Admin"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#1b261b]/[0.06] px-5">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="sr-only">Elegant Sip</span>
            <span className="rounded bg-[#1b261b]/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#4a584a]">Admin</span>
          </span>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-[#4a584a] hover:bg-[#1b261b]/[0.05] lg:hidden" aria-label="Close menu">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2">
          {GROUPS.map((g, i) => {
            const items = g.items.filter(allowed)
            if (!items.length) return null
            return (
              <div key={g.label ?? i} className={i ? 'mt-3' : ''}>
                {g.label && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#4a584a]/80">{g.label}</p>}
                <ul className="space-y-0.5">{items.map(item)}</ul>
              </div>
            )
          })}
        </nav>

        <div className="shrink-0 border-t border-[#1b261b]/[0.06] px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5">
          {allowed('settings') && <ul className="mb-1">{item('settings')}</ul>}
          <div className="px-1 pt-1">
            <p className="flex items-baseline justify-between gap-2 px-2">
              <span className="truncate text-sm font-semibold text-[#1b261b]">{user.name}</span>
              <span className="shrink-0 text-xs text-[#4a584a]">{user.role}</span>
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Link to="/" className={footButton}>
                <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 9.5 5.5 4h13L20 9.5M4 9.5h16M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20" />
                </svg>
                View shop
              </Link>
              <button onClick={onSignOut} className={`${footButton} hover:!border-rose-200 hover:bg-rose-50 hover:text-rose-700`}>
                <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 16l4-4-4-4M19 12H9" />
                </svg>
                Sign out
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}

/** The main sections first; the rest are a tap away under Menu. */
const BOTTOM_PREFERRED: Section[] = ['orders', 'insights', 'products', 'returns', 'inventory', 'customers']

/** Tab bar along the bottom on phones and tablets, where the sidebar is folded away. */
export function BottomNav({ section, allowed, badges, menuOpen, onSection, onMenu }: { section: Section; allowed: (s: Section) => boolean; badges: Partial<Record<Section, number>>; menuOpen: boolean; onSection: (s: Section) => void; onMenu: () => void }) {
  const items = BOTTOM_PREFERRED.filter(allowed).slice(0, 4)
  const tab = (active: boolean) => `relative flex min-h-[3.5rem] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${active ? 'text-[#315b26]' : 'text-[#4a584a]'}`
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[#1b261b]/[0.08] bg-white/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur lg:hidden">
      {items.map((s) => {
        const active = section === s && !menuOpen
        const badge = badges[s] ?? 0
        return (
          <button key={s} onClick={() => onSection(s)} aria-current={active ? 'page' : undefined} className={tab(active)}>
            {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b bg-[#4a7333]" aria-hidden="true" />}
            <span className="relative">
              <Icon section={s} />
              {badge > 0 && <span className="absolute -right-3 -top-1.5 min-w-[1.125rem] rounded-full bg-[#4a7333] px-1 text-center text-[10px] leading-[1.125rem] text-white">{badge > 99 ? '99+' : badge}</span>}
            </span>
            {SECTION_LABEL[s]}
          </button>
        )
      })}
      <button onClick={onMenu} aria-expanded={menuOpen} className={tab(menuOpen || !items.includes(section))}>
        {(menuOpen || !items.includes(section)) && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b bg-[#4a7333]" aria-hidden="true" />}
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        Menu
      </button>
    </nav>
  )
}
