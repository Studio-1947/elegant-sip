import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Product } from '@elegantsip/shared'
import { api, type OfferAction } from '../../lib/api'
import { formatINR } from '../../lib/currency'
import { refreshCatalogue } from '../../lib/liveCatalogue'
import { cardClass, errorText, primaryButton, quietButton } from './adminUi'
import AddProductForm from './AddProductForm'
import ProductDetailsForm from './ProductDetailsForm'
import ProductPacks from './ProductPacks'
import ProductPhotos from './ProductPhotos'
import OfferConfirm from './OfferConfirm'
import { useFeedback } from './ui/Feedback'
import { useCan } from './permissions'
import Modal from './ui/Modal'
import { Empty, LoadFailed, Spinner, Switch, Tabs } from './ui/controls'

/* ────────────────────────────────────────────────────────────────────────────
 * Products — everything on a product card and page, editable here: photos,
 * packs (prices, stock, sizes, offers), text, category, status, and retiring.
 *
 * Reads the live catalogue, not the build-time snapshot, and every save goes
 * straight to the API. Checkout uses a change at once, the storefront on the
 * next page load, the Meta feed within 5 minutes. The seed that runs on each
 * deploy leaves these edits alone unless that tea's definition in code changes.
 * ──────────────────────────────────────────────────────────────────────────── */

type EditorTab = 'photos' | 'packs' | 'details'
type Filter = 'all' | 'active' | 'coming-soon' | 'retired' | 'low'

const stockOf = (p: Product) => p.variants.reduce((a, v) => a + v.stock, 0)
/** Packs at or under the shop's low-stock threshold, counted only for a tea on sale. */
const lowPacks = (p: Product, threshold: number) =>
  p.status === 'active' && !p.archivedAt ? p.variants.filter((v) => v.stock <= threshold).length : 0
const lowestPrice = (p: Product) => {
  const prices = p.variants.map((v) => v.price).filter((x) => x > 0)
  return prices.length ? Math.min(...prices) : null
}
const matches = (p: Product, query: string) => {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [p.name, p.category, p.slug, ...p.tastingNotes].some((text) => text.toLowerCase().includes(q))
}

const TABS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'On sale' },
  { value: 'coming-soon', label: 'Coming soon' },
  { value: 'low', label: 'Low stock' },
  { value: 'retired', label: 'Retired' },
]

/** `refreshKey` changes when the admin's Refresh is pressed: the list reloads, an open editor stays as it is. */
export default function ProductsPanel({ active = true, refreshKey = 0 }: { active?: boolean; refreshKey?: number }) {
  const { toast } = useFeedback()
  const can = useCan()
  // Managers see the catalogue but cannot change it; the API refuses the writes either way.
  const editable = can('products.edit')
  const canOffer = can('offers.manage')
  const [products, setProducts] = useState<Product[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [tab, setTab] = useState<EditorTab>('photos')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const shownProducts = useRef(false)
  useEffect(() => {
    shownProducts.current = products.length > 0
  }, [products])
  const [busy, setBusy] = useState<string | null>(null)
  const [offer, setOffer] = useState<{ action: OfferAction; slug?: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [threshold, setThreshold] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  // `loading` starts true; Reload sets it before calling this. State is only
  // set from the promise callbacks, never synchronously in the effect.
  const load = useCallback(
    () =>
      api.admin
        .products()
        .then(({ products: all }) => {
          setProducts(all)
          setFailed(null)
          // Bring the shop pages open in this tab up to date as well.
          void refreshCatalogue(true)
        })
        // With nothing on screen yet the failure takes the list's place; otherwise the list stays and a toast says so.
        .catch((cause) => {
          const text = errorText(cause, 'Could not load products.')
          if (shownProducts.current) toast({ tone: 'error', text })
          else setFailed(text)
        })
        .finally(() => setLoading(false)),
    [toast],
  )

  // Loads when the tab is first opened and again each time it is reopened, so
  // stock changed in Inventory (or by orders) is never shown stale here.
  useEffect(() => {
    if (active) void load()
  }, [active, load, refreshKey])

  // The same threshold as the low-stock list and alerts (Settings). Only those
  // who can open Settings can read it; for others only sold-out packs count as low.
  const canReadSettings = can('settings.manage')
  useEffect(() => {
    if (!canReadSettings) return
    api.storeSettings
      .get()
      .then((s) => setThreshold(s.lowStockThreshold))
      .catch(() => setThreshold(null))
  }, [canReadSettings])

  // Close the bulk-actions menu on a click outside it or on Escape.
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const toggleListed = async (p: Product, onSale: boolean) => {
    setBusy(p.slug)
    try {
      // Retiring takes a tea off the shop, out of the Meta feed, and stops orders.
      await api.admin.updateProduct(p.slug, { archived: !onSale })
      toast({
        tone: 'ok',
        title: onSale ? `${p.name} is back on sale` : `${p.name} is retired`,
        text: onSale ? 'On the shop for new visits now; back in the Meta feed within 5 minutes.' : 'Off the shop and can’t be ordered; out of the Meta feed within 5 minutes.',
      })
      await load()
    } catch (cause) {
      toast({ tone: 'error', text: errorText(cause, 'Could not change visibility.') })
    } finally {
      setBusy(null)
    }
  }

  // Counts for the filter chips, so the toolbar says where the work is.
  const counts = useMemo(() => {
    const t = threshold ?? 0
    return {
      all: products.length,
      active: products.filter((p) => !p.archivedAt && p.status === 'active').length,
      'coming-soon': products.filter((p) => !p.archivedAt && p.status === 'coming-soon').length,
      low: products.filter((p) => lowPacks(p, t) > 0).length,
      retired: products.filter((p) => !!p.archivedAt).length,
    }
  }, [products, threshold])

  const shown = useMemo(
    () =>
      products.filter((p) => {
        if (!matches(p, query)) return false
        if (filter === 'active') return !p.archivedAt && p.status === 'active'
        if (filter === 'coming-soon') return !p.archivedAt && p.status === 'coming-soon'
        if (filter === 'retired') return !!p.archivedAt
        if (filter === 'low') return lowPacks(p, threshold ?? 0) > 0
        return true
      }),
    [products, query, filter, threshold],
  )

  const current = products.find((p) => p.slug === editing) ?? null
  const saved = () => void load()
  const open = (slug: string, at: EditorTab) => {
    setTab(at)
    setEditing(slug)
  }
  const filtering = query.trim() !== '' || filter !== 'all'

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1b261b]">Teas on your shop</h2>
          <p className="mt-1 max-w-xl text-sm text-[#4a584a]">
            {products.length === 0
              ? 'Add a tea to get started.'
              : `${counts.all} tea${counts.all === 1 ? '' : 's'} · ${counts.active} on sale${counts['coming-soon'] ? ` · ${counts['coming-soon']} coming soon` : ''}${counts.low ? ` · ${counts.low} low on stock` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editable && (
            <button onClick={() => setAdding(true)} className={primaryButton}>
              + Add tea
            </button>
          )}
          {canOffer && (
          <div ref={menu} className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className={quietButton}
            >
              Bulk actions
              <span aria-hidden="true" className="text-[#4a584a]">▾</span>
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="adm-pop absolute right-0 z-30 mt-2 w-72 overflow-hidden rounded-2xl border border-[#1b261b]/10 bg-white p-1.5 shadow-[0_20px_50px_-20px_rgba(15,22,15,0.4)]"
              >
                <p className="px-3 pb-1 pt-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#4a584a]">Every tea at once</p>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    setOffer({ action: 'end-offer' })
                  }}
                  className="block w-full rounded-xl px-3 py-2 text-left transition hover:bg-[#1b261b]/[0.04]"
                >
                  <span className="block text-xs font-semibold text-[#1b261b]">End every offer…</span>
                  <span className="block text-[11px] text-[#4a584a]">Previews each pack, then removes the sale prices.</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    setOffer({ action: 'clear-compare-at' })
                  }}
                  className="block w-full rounded-xl px-3 py-2 text-left transition hover:bg-[#1b261b]/[0.04]"
                >
                  <span className="block text-xs font-semibold text-[#1b261b]">Remove struck-out prices…</span>
                  <span className="block text-[11px] text-[#4a584a]">Leaves the selling price alone.</span>
                </button>
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      {/* Search, filters and reload: find a tea before scrolling the grid. */}
      <div className="mb-4 rounded-2xl border border-[#1b261b]/[0.08] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[13rem] flex-1">
            <span className="sr-only">Search teas</span>
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4a584a]/70"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="9" cy="9" r="5.5" />
              <path d="m13.5 13.5 3 3" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search teas…"
              className="block w-full rounded-xl border border-[#1b261b]/10 bg-[#fbfcf9] py-2 pl-9 pr-9 text-sm text-[#1b261b] placeholder:text-[#4a584a]/60 focus:border-[#8bb56e] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#8bb56e]/15"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-[#4a584a] transition hover:bg-[#1b261b]/5 hover:text-[#1b261b]"
              >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l8 8M14 6l-8 8" />
                </svg>
              </button>
            )}
          </label>
          <button
            onClick={() => {
              setLoading(true)
              void load()
            }}
            disabled={loading}
            className={quietButton}
            title="Reload the catalogue"
          >
            {loading ? <Spinner className="h-3.5 w-3.5" /> : <span aria-hidden="true">↻</span>} Reload
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setFilter(t.value)}
              aria-pressed={filter === t.value}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                filter === t.value
                  ? 'bg-[#1b261b] text-white shadow-sm'
                  : 'bg-[#1b261b]/[0.04] text-[#4a584a] hover:bg-[#1b261b]/[0.08] hover:text-[#1b261b]'
              }`}
            >
              {t.label}
              <span className={`ml-1.5 tabular-nums ${filter === t.value ? 'text-white/70' : 'text-[#4a584a]'}`}>{counts[t.value]}</span>
            </button>
          ))}
          {filtering && (
            <button
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
              className="rounded-full px-3 py-1.5 text-xs font-semibold text-[#4a7333] underline-offset-2 hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {failed && products.length === 0 && !loading ? (
        <LoadFailed
          text={failed}
          onRetry={() => {
            setLoading(true)
            void load()
          }}
        />
      ) : loading && products.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-32 rounded-2xl" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <Empty title="No products yet">Add the first tea with the button above.</Empty>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#1b261b]/15 bg-white/60 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[#1b261b]">No teas match {query.trim() ? `“${query.trim()}”` : 'this filter'}</p>
          <p className="mt-1 text-xs text-[#4a584a]">Try another word, or look at every tea.</p>
          <button
            onClick={() => {
              setQuery('')
              setFilter('all')
            }}
            className={`${quietButton} mt-4`}
          >
            Show all {products.length} teas
          </button>
        </div>
      ) : (
        <>
          {/* One card = one tea. The whole card opens the editor; the switch
              stays a separate control so it can retire a tea in one click. */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((p, i) => {
              const price = lowestPrice(p)
              const stock = stockOf(p)
              const low = threshold === null ? 0 : lowPacks(p, threshold)
              const onSale = !p.archivedAt
              return (
                <article
                  key={p.slug}
                  style={{ '--i': Math.min(i, 12) } as CSSProperties}
                  className={`adm-rise group relative ${cardClass} ${p.archivedAt ? 'opacity-75' : ''}`}
                >
                  <button
                    onClick={() => open(p.slug, 'photos')}
                    className="flex w-full items-stretch gap-3 rounded-2xl p-3 pr-14 text-left focus:outline-none focus-visible:ring-4 focus-visible:ring-[#8bb56e]/30"
                    aria-label={`Edit ${p.name}`}
                  >
                    <span className="relative h-[84px] w-[84px] flex-shrink-0 overflow-hidden rounded-xl bg-[#f2f4ef]">
                      <img src={p.imageSrc} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                      {p.images.length > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold text-white backdrop-blur">
                          {1 + p.images.length}
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="line-clamp-2 text-sm font-bold leading-snug text-[#1b261b]">{p.name}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        <span className="rounded-full bg-[#1b261b]/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#4a584a]">{p.category}</span>
                        {p.status === 'coming-soon' && !p.archivedAt && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Coming soon</span>
                        )}
                        {p.archivedAt && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-600">Retired</span>}
                      </span>
                      <span className="mt-auto flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-2">
                        <span className="text-sm font-bold text-[#1b261b]">{price === null ? 'No price' : formatINR(price)}</span>
                        <span className="text-[11px] text-[#4a584a]">
                          {p.variants.filter((v) => v.price > 0).length > 1 && price !== null ? 'from · ' : ''}
                          {stock} in stock
                        </span>
                        {low > 0 && (
                          <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                            {low} pack{low === 1 ? '' : 's'} low
                          </span>
                        )}
                      </span>
                    </span>
                  </button>

                  <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-1">
                    <Switch
                      checked={onSale}
                      disabled={busy === p.slug || !editable}
                      onChange={(v) => void toggleListed(p, v)}
                      label={`${p.name} on sale (off retires it)`}
                    />
                    <span className={`text-[9px] font-semibold uppercase tracking-wide ${onSale ? 'text-[#4a7333]' : 'text-stone-500'}`}>
                      {busy === p.slug ? 'Saving…' : onSale ? 'On sale' : 'Retired'}
                    </span>
                  </div>

                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 right-3 text-xs font-semibold text-[#4a7333] opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    Edit →
                  </span>
                </article>
              )
            })}
          </div>
          {shown.length !== products.length && (
            <p className="mt-3 text-[11px] text-[#4a584a]">
              Showing {shown.length} of {products.length} teas.
            </p>
          )}
        </>
      )}

      <Modal open={current !== null} onClose={() => setEditing(null)} size="xl" eyebrow={editable ? 'Edit product' : 'View product'} title={current?.name ?? ''}>
        {current && (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <Tabs<EditorTab>
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'photos', label: 'Photos', badge: 1 + current.images.length },
                  { value: 'packs', label: 'Packs & prices' },
                  { value: 'details', label: 'Details' },
                ]}
              />
              <a href={`/product/${current.slug}`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#4a7333] hover:underline">
                View on site ↗
              </a>
            </div>
            {!editable && <p className="-mt-3 mb-4 text-[11px] font-semibold text-[#4a584a]">View only. A Super admin changes products, prices and offers.</p>}
            <p className={`-mt-3 mb-4 text-[11px] text-[#4a584a] ${editable ? '' : 'hidden'}`}>
              {tab === 'photos' && 'Every photo change saves the moment you make it.'}
              {tab === 'packs' && 'Each pack saves with its own button.'}
              {tab === 'details' && 'Text and info cards save together with “Save details”.'}
            </p>
            {/* Keyed on the saved product so each form resets to what the API holds after a save. */}
            <fieldset disabled={!editable} key={`${tab}-${JSON.stringify(current)}`} className="adm-rise m-0 min-w-0 border-0 p-0">
              {tab === 'photos' && <ProductPhotos product={current} onSaved={saved} notify={toast} />}
              {tab === 'packs' && (
                <>
                  {canOffer && current.variants.some((v) => v.compareAtPrice) && (
                    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[#8bb56e]/10 p-3 text-xs text-[#315b26]">
                      <span className="mr-auto">This tea has an offer running.</span>
                      <button onClick={() => setOffer({ action: 'end-offer', slug: current.slug })} className={quietButton}>
                        End offer…
                      </button>
                      <button onClick={() => setOffer({ action: 'clear-compare-at', slug: current.slug })} className={quietButton}>
                        Remove struck-out price…
                      </button>
                    </div>
                  )}
                  <ProductPacks product={current} onSaved={saved} notify={toast} />
                </>
              )}
              {tab === 'details' && <ProductDetailsForm product={current} onSaved={saved} notify={toast} />}
            </fieldset>
          </>
        )}
      </Modal>

      <Modal open={adding} onClose={() => setAdding(false)} size="lg" eyebrow="New product" title="Add a tea">
        {adding && (
          <AddProductForm
            onCancel={() => setAdding(false)}
            onCreated={(slug) => {
              setAdding(false)
              toast({ tone: 'ok', title: 'Tea added', text: 'Add more photos, the brewing card and its garden here. New teas get their own search-engine page on the next deploy.' })
              void load().then(() => open(slug, 'photos'))
            }}
          />
        )}
      </Modal>

      {/* Ending offers: the server previews every pack it will change before anything is saved. */}
      <Modal
        open={offer !== null}
        onClose={() => setOffer(null)}
        size="md"
        eyebrow={offer?.slug ? (products.find((p) => p.slug === offer.slug)?.name ?? 'One tea') : 'Every tea'}
        title={offer?.action === 'end-offer' ? 'End offer' : 'Remove struck-out price'}
      >
        {offer && (
          <OfferConfirm
            key={`${offer.action}-${offer.slug ?? 'all'}`}
            action={offer.action}
            productSlug={offer.slug}
            onCancel={() => setOffer(null)}
            onDone={(text) => {
              setOffer(null)
              toast({ tone: 'ok', title: 'Offers updated', text })
              saved()
            }}
          />
        )}
      </Modal>
    </section>
  )
}
