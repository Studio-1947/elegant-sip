import { lazy, Suspense, useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { isStaffRole, type Permission } from '@elegantsip/shared/permissions'
import { useAuth } from './AuthContext'
import { api, type AdminConfig, type AdminOrderPage, type AdminOrderStatus, type AdminReturnRequest, type LowStockVariant } from '../lib/api'
import { Link, useDocumentMeta } from '../lib/router'
import Sidebar, { BottomNav, INSIGHTS_VIEWS, SECTION_LABEL, type Section } from './admin/Sidebar'
import { viewFromUrl, type InsightsView } from './admin/insights/useInsightsUrl'
import OrdersPanel from './admin/OrdersPanel'
import ProductsPanel from './admin/ProductsPanel'
import ReturnsPanel from './admin/ReturnsPanel'
import RestockForm from './admin/RestockForm'
import ReviewQueue from './admin/ReviewQueue'
import MfaNudge from './admin/MfaNudge'
import GardenEditor from './admin/GardenEditor'
import StoreSettings from './admin/StoreSettings'
import EmailOutbox from './admin/EmailOutbox'
import AuditLog from './admin/AuditLog'
import OrderDetailModal from './admin/OrderDetailModal'
import InventoryPanel from './admin/InventoryPanel'
import CustomersPanel from './admin/CustomersPanel'
import CartsPanel from './admin/CartsPanel'
import ReportsPanel from './admin/ReportsPanel'
import MessagesPanel from './admin/MessagesPanel'
import StaffPanel from './admin/StaffPanel'
import { staffRoleLabel, useCan, whoCan } from './admin/permissions'
import { cardClass, errorText, quietButton } from './admin/adminUi'
import { FeedbackProvider, useFeedback } from './admin/ui/Feedback'
import Modal from './admin/ui/Modal'
import { Spinner } from './admin/ui/controls'

// Insights is its own chunk: only staff who open the tab download it.
const InsightsPage = lazy(() => import('./admin/insights/InsightsPage'))

/* Sections that load their own data and hold no unsaved edits. Orders and
   Returns already reload from the page's own data; Products reloads its list
   in place, so an open editor survives. */
const REMOUNT_ON_REFRESH = new Set<Section>(['insights', 'inventory', 'customers', 'carts', 'reports', 'messages', 'reviews'])

/* ────────────────────────────────────────────────────────────────────────────
 * Staff dashboard: orders, returns, products, inventory, customers, carts, reports,
 * reviews, gardens, messages and settings. Each section needs a permission from
 * the shared map (packages/shared/src/permissions.ts); the API checks the same
 * map again on every request. The open section lives in the URL (?section=).
 * ──────────────────────────────────────────────────────────────────────────── */

/** What each section needs. Settings opens for anyone holding one of its parts. */
const SECTION_NEEDS: Record<Section, Permission[]> = {
  orders: ['orders.view'],
  insights: ['insights.view'],
  returns: ['returns.manage'],
  products: ['products.view'],
  inventory: ['inventory.view'],
  customers: ['customers.view'],
  carts: ['carts.view'],
  reports: ['reports.view'],
  reviews: ['reviews.moderate'],
  gardens: ['products.view'],
  messages: ['messages.view'],
  settings: ['settings.manage', 'outbox.manage', 'audit.view', 'staff.manage'],
}
const SECTIONS = Object.keys(SECTION_NEEDS) as Section[]
const isSection = (value: string | null): value is Section => !!value && (SECTIONS as string[]).includes(value)

/** The section named in the URL, if any. */
const sectionFromUrl = (): Section | null => {
  const value = new URLSearchParams(window.location.search).get('section')
  return isSection(value) ? value : null
}

/** Keeps ?section= in step without a navigation (no scroll jump, no history entry per tab). */
function writeSection(section: Section) {
  const url = new URL(window.location.href)
  url.search = ''
  url.searchParams.set('section', section)
  window.history.replaceState(null, '', `${url.pathname}${url.search}`)
}

function NoAccess({ section }: { section: Section }) {
  const who = whoCan(SECTION_NEEDS[section][0])
  return (
    <div className={`p-8 text-center ${cardClass}`}>
      <h2 className="text-lg font-bold">You don't have access to this section</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-[#4a584a]">
        {who ? `Only a ${who} can open ${section}. Ask them if you need something from here.` : 'This section is not available to your role.'}
      </p>
    </div>
  )
}

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f4f6f1] px-6 text-[#1b261b]">
      <div className="adm-pop w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-[0_30px_70px_-30px_rgba(15,22,15,0.35)] ring-1 ring-black/5">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#8bb56e]/15 text-2xl">🔒</span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">{title}</h1>
        {children}
        <Link to="/" className="mt-4 block text-xs font-semibold text-[#4a7333] hover:underline">
          Back to the shop
        </Link>
      </div>
    </div>
  )
}

function Stat({ label, value, hint, tone, onClick, index }: { label: string; value: number; hint: string; tone: 'green' | 'violet' | 'amber' | 'rose'; onClick: () => void; index: number }) {
  const tones = {
    green: 'from-[#8bb56e]/25 text-[#315b26]',
    violet: 'from-violet-200/60 text-violet-800',
    amber: 'from-amber-200/60 text-amber-800',
    rose: 'from-rose-200/60 text-rose-800',
  }
  return (
    <button onClick={onClick} style={{ '--i': index } as CSSProperties} className={`adm-rise group flex items-center justify-between gap-3 px-4 py-3 text-left ${cardClass}`}>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-[#1b261b]">{label}</span>
        <span className="hidden truncate text-xs text-[#4a584a] sm:block">{hint}</span>
      </span>
      <span className={`text-2xl font-bold tabular-nums ${value > 0 ? tones[tone].split(' ')[1] : 'text-[#1b261b]/30'}`}>{value}</span>
    </button>
  )
}

function Dashboard() {
  const { user, logout } = useAuth()
  const { toast } = useFeedback()
  const can = useCan()
  const allowed = (s: Section) => SECTION_NEEDS[s].some(can)
  const [section, setSectionState] = useState<Section>(() => sectionFromUrl() ?? 'orders')
  const setSection = useCallback((next: Section) => {
    setSectionState(next)
    writeSection(next)
  }, [])
  const [insightsView, setInsightsView] = useState<InsightsView>(viewFromUrl)
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const [orderFilter, setOrderFilter] = useState<'' | AdminOrderStatus>('')
  const [counts, setCounts] = useState<AdminOrderPage['counts'] | null>(null)
  const [ordersKey, setOrdersKey] = useState(0)
  // Bumped by Refresh only, so the section on screen loads again too.
  const [refreshCount, setRefreshCount] = useState(0)
  const [openOrder, setOpenOrder] = useState<string | null>(null)
  const [config, setConfig] = useState<AdminConfig | null>(null)
  const [requests, setRequests] = useState<AdminReturnRequest[]>([])
  const [lowStock, setLowStock] = useState<LowStockVariant[]>([])
  const [loading, setLoading] = useState(true)
  const [statusOpen, setStatusOpen] = useState(false)
  const [stockOpen, setStockOpen] = useState(false)

  // Tile counts come from the server for the whole shop; the order list pages
  // itself. `loading` starts true; Refresh sets it first.
  const load = useCallback(
    () =>
      // Low stock uses the threshold from Shop settings.
      Promise.all([api.admin.listOrders({ limit: 1 }), api.admin.config(), api.admin.listReturnRequests(), api.admin.lowStock()])
        /* Every part of the header is open to both staff roles today; if the
           map changes, a refused part shows as a toast, never as a broken page. */
        .then(([o, c, r, l]) => {
          setCounts(o.counts)
          setConfig(c)
          setRequests(r.requests)
          setLowStock(l.variants)
        })
        .catch((cause) => toast({ tone: 'error', text: errorText(cause, 'Could not load the dashboard.') }))
        .finally(() => setLoading(false)),
    [toast],
  )

  useEffect(() => {
    void load()
  }, [load])

  /* Lets the phone bottom bar sit above the iPhone home indicator
     (env(safe-area-inset-*) is 0 without it). Only while the admin is open,
     so the shop's layout is untouched. */
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    if (!meta) return
    const before = meta.content
    if (!/viewport-fit=/.test(before)) meta.content = `${before}, viewport-fit=cover`
    return () => {
      meta.content = before
    }
  }, [])

  const refreshLowStock = useCallback(
    () =>
      api.admin
        .lowStock()
        .then((r) => setLowStock(r.variants))
        .catch((cause) => toast({ tone: 'error', text: errorText(cause, 'The low-stock list could not be refreshed.') })),
    [toast],
  )

  const refresh = () => {
    setLoading(true)
    setOrdersKey((k) => k + 1)
    setRefreshCount((n) => n + 1)
    void load()
  }
  // After an order or request changes: tiles, request list and the open list.
  const changed = useCallback(() => {
    setOrdersKey((k) => k + 1)
    void load()
  }, [load])
  const closeOrder = useCallback(() => setOpenOrder(null), [])

  const toPack = counts?.paid ?? 0
  const toShip = counts?.packed ?? 0
  const awaiting = requests.filter((r) => r.status === 'requested').length

  const checks = config
    ? [
        { label: 'Payments', ready: config.paymentsLive, value: config.paymentsLive ? 'Razorpay live' : config.paymentProvider === 'razorpay' ? 'Razorpay test mode' : `${config.paymentProvider} (not live)` },
        { label: 'Customer email', ready: config.emailConfigured, value: config.emailConfigured ? 'Configured' : 'Not configured' },
        { label: 'GST invoice', ready: config.gstinConfigured, value: config.gstinConfigured ? 'GSTIN configured' : 'GSTIN needed' },
        { label: 'Shipping', ready: config.shippingLive, value: config.shippingLive ? 'Shiprocket live' : config.shippingProvider === 'fake' ? 'Shiprocket test mode' : 'Manual tracking' },
        {
          label: 'Meta server events',
          ready: config.metaServerEvents === 'live' && !config.metaServerEventsError,
          value: config.metaServerEventsError ? `Failing: ${config.metaServerEventsError}` : config.metaServerEvents === 'live' ? 'Conversions API live' : config.metaServerEvents === 'test' ? 'Test events only' : 'Not configured',
        },
        { label: 'Seller location', ready: true, value: config.sellerState },
      ]
    : []
  const ready = checks.filter((c) => c.ready).length

  const showOrders = (filter: '' | AdminOrderStatus) => {
    setOrderFilter(filter)
    setSection('orders')
  }

  const title = section === 'insights' ? INSIGHTS_VIEWS.find((v) => v.value === insightsView)?.label : SECTION_LABEL[section]

  return (
    <div className="min-h-screen bg-[#f4f6f1] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-[#1b261b]">
      <Sidebar
        section={section}
        insightsView={insightsView}
        allowed={allowed}
        badges={{ orders: toPack + toShip, returns: awaiting, inventory: lowStock.length }}
        open={menuOpen}
        onClose={closeMenu}
        onSection={setSection}
        onInsightsView={setInsightsView}
        user={{ name: user?.name && !user.nameIsPlaceholder ? user.name : (user?.email ?? 'Staff'), role: staffRoleLabel(user?.role) ?? 'Staff' }}
        onSignOut={() => void logout()}
      />

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[#1b261b]/[0.08] bg-[#f4f6f1]/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <h1 className={`min-w-0 flex-1 truncate text-base font-bold ${section === 'insights' ? 'hidden lg:block' : ''}`}>
            {section === 'insights' && <span className="font-normal text-[#4a584a]">Insights / </span>}
            {title}
          </h1>
          {section === 'insights' && (
            // Without the sidebar, the Insights view is chosen from the title.
            <label className="flex min-w-0 flex-1 items-center text-base lg:hidden">
              <span className="shrink-0 text-[#4a584a]">Insights /&nbsp;</span>
              <select value={insightsView} onChange={(e) => setInsightsView(e.target.value as InsightsView)} aria-label="Insights view" className="min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-5 font-bold text-[#1b261b] outline-none" style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231b261b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right center', backgroundSize: '1rem' }}>
                {INSIGHTS_VIEWS.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {config && (
            <button onClick={() => setStatusOpen(true)} className={quietButton} aria-label={`System status, ${ready} of ${checks.length} checks ready`}>
              <span className={`h-2 w-2 rounded-full ${ready === checks.length ? 'bg-[#4a7333]' : 'bg-amber-500'}`} />
              <span className="hidden sm:inline">
                {ready}/{checks.length} checks ready
              </span>
            </button>
          )}
          <button onClick={refresh} disabled={loading} className={quietButton} aria-label="Refresh">
            {loading ? <Spinner className="h-3.5 w-3.5" /> : <span aria-hidden="true">↻</span>}
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </header>

        <div className="mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:py-6">
          <MfaNudge />

          {section === 'orders' && allowed('orders') && (
            <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat index={0} label="To pack" value={toPack} hint="Paid orders" tone="green" onClick={() => showOrders('paid')} />
              <Stat index={1} label="To ship" value={toShip} hint="Packed orders" tone="violet" onClick={() => showOrders('packed')} />
              <Stat index={2} label="Requests" value={awaiting} hint="Returns and cancellations" tone="amber" onClick={() => setSection('returns')} />
              <Stat index={3} label="Low stock" value={lowStock.length} hint="At your stock threshold" tone="rose" onClick={() => setStockOpen(true)} />
            </div>
          )}

          {/* Refresh mounts the section again so it reloads. Sections with editors
              (Gardens, Settings) are left as they are, so no unsaved change is lost. */}
          <div key={REMOUNT_ON_REFRESH.has(section) ? `${section}:${refreshCount}` : section} className="adm-rise">
            {!allowed(section) && <NoAccess section={section} />}
            {allowed(section) && section === 'orders' && (
              <OrdersPanel filter={orderFilter} onFilter={setOrderFilter} counts={counts} refreshKey={ordersKey} onChanged={changed} onOpen={setOpenOrder} />
            )}
            {allowed(section) && section === 'insights' && (
              <Suspense
                fallback={
                  <div className="grid place-items-center py-24 text-[#4a7333]">
                    <Spinner className="h-7 w-7" />
                  </div>
                }
              >
                <InsightsPage view={insightsView} onOpen={(target, status) => (target === 'orders' ? showOrders(status ?? '') : setSection(target))} />
              </Suspense>
            )}
            {allowed(section) && section === 'inventory' && <InventoryPanel />}
            {allowed(section) && section === 'customers' && <CustomersPanel onOpenOrder={setOpenOrder} />}
            {allowed(section) && section === 'carts' && <CartsPanel onOpenOrder={setOpenOrder} />}
            {allowed(section) && section === 'reports' && <ReportsPanel />}
            {allowed(section) && section === 'messages' && <MessagesPanel />}
            {allowed(section) && section === 'reviews' && <ReviewQueue />}
            {allowed(section) && section === 'gardens' && <GardenEditor />}
            {allowed(section) && section === 'settings' && (
              <div className="space-y-8">
                {can('settings.manage') && <StoreSettings onSaved={() => void refreshLowStock()} />}
                {can('staff.manage') && <StaffPanel />}
                {can('outbox.manage') && <EmailOutbox />}
                {can('audit.view') && <AuditLog />}
              </div>
            )}
            {allowed(section) && section === 'returns' && (
              <ReturnsPanel requests={requests} onChanged={changed} onOpen={setOpenOrder} />
            )}
          </div>
          {/* Kept mounted so the product list is not refetched on every tab switch. */}
          {allowed('products') && (
            <div hidden={section !== 'products'} className={section === 'products' ? 'adm-rise' : ''}>
              <ProductsPanel active={section === 'products'} refreshKey={refreshCount} />
            </div>
          )}
        </div>
      </div>

      <BottomNav section={section} allowed={allowed} badges={{ orders: toPack + toShip, returns: awaiting, inventory: lowStock.length }} menuOpen={menuOpen} onSection={setSection} onMenu={() => setMenuOpen((o) => !o)} />

      <OrderDetailModal number={openOrder} onClose={closeOrder} onChanged={changed} />

      <Modal open={statusOpen} onClose={() => setStatusOpen(false)} size="sm" eyebrow="Setup" title="System status">
        <ul className="space-y-2">
          {checks.map((c, i) => (
            <li key={c.label} style={{ '--i': i } as CSSProperties} className="adm-rise flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 ring-1 ring-[#1b261b]/[0.07]">
              <span className="text-sm text-[#4a584a]">{c.label}</span>
              <span className={`flex items-center gap-2 text-sm font-semibold ${c.ready ? 'text-[#315b26]' : 'text-amber-700'}`}>
                <span className={`h-2 w-2 rounded-full ${c.ready ? 'bg-[#4a7333]' : 'bg-amber-500'}`} />
                {c.value}
              </span>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal
        open={stockOpen}
        onClose={() => setStockOpen(false)}
        size="sm"
        eyebrow="Inventory"
        title={lowStock.length ? `${lowStock.length} pack${lowStock.length === 1 ? '' : 's'} running low` : 'Stock looks healthy'}
        footer={
          <button
            onClick={() => {
              setStockOpen(false)
              setSection('inventory')
            }}
            className={quietButton}
          >
            Open inventory
          </button>
        }
      >
        {lowStock.length === 0 ? (
          <p className="text-sm text-[#4a584a]">Every pack is above the low-stock threshold set in Settings.</p>
        ) : (
          <ul className="space-y-2">
            {lowStock.map((v, i) => (
              <li key={`${v.productSlug}-${v.size}`} style={{ '--i': i } as CSSProperties} className="adm-rise flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 ring-1 ring-[#1b261b]/[0.07]">
                <span className="text-sm">
                  {v.productName} <span className="text-[#4a584a]">, {v.size}</span>
                </span>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  <b className={`rounded-lg px-2 py-0.5 font-mono text-sm ${v.stock === 0 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>{v.stock} left</b>
                  <RestockForm
                    productSlug={v.productSlug}
                    productName={v.productName}
                    size={v.size}
                    onRestocked={(message) => {
                      toast({ tone: 'ok', title: 'Restocked', text: message })
                      void refreshLowStock()
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  )
}

export default function AdminPage() {
  const { user, loading } = useAuth()
  useDocumentMeta('Staff Operations | Elegant Sip', 'Restricted staff order operations.', { noindex: true })

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f4f6f1] text-[#4a7333]">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  if (!user) {
    return (
      <Gate title="Staff access">
        <p className="mt-2 text-sm text-[#4a584a]">Sign in with a staff account to manage orders and products.</p>
        <Link to="/account" className="mt-6 inline-flex rounded-xl bg-[#1b261b] px-6 py-3 text-xs font-bold uppercase tracking-widest text-white transition hover:-translate-y-px hover:bg-[#2c3d2c]">
          Sign in
        </Link>
      </Gate>
    )
  }

  if (!isStaffRole(user.role)) {
    return (
      <Gate title="Restricted area">
        <p className="mt-2 text-sm text-[#4a584a]">This area is only for authorised Elegant Sip staff.</p>
        <Link to="/account" className="mt-6 inline-flex rounded-xl px-6 py-3 text-xs font-bold uppercase tracking-widest ring-1 ring-[#1b261b]/15 transition hover:ring-[#8bb56e]">
          Back to account
        </Link>
      </Gate>
    )
  }

  return (
    <FeedbackProvider>
      <Dashboard />
    </FeedbackProvider>
  )
}
