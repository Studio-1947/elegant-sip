import { useState, type KeyboardEvent } from 'react'
import PremiumTag from './PremiumTag'
import { useCart } from './CartContext'
import { getDefaultVariant, isBestSeller, teaNameOf, varietyOf, type Product } from '../data/products'
import { Link, navigate } from '../lib/router'
import { track } from '../lib/analytics'
import { formatINR } from '../lib/currency'
import PriceTag from './PriceTag'
import { FREE_SHIPPING_THRESHOLD } from '../lib/pricing'
import ProductCardGallery from './ProductCardGallery'
import { useUi } from './UiContext'
import AnimatedAddToCartButton from './AnimatedAddToCartButton'
import HeartBurst from './HeartBurst'

export default function ProductCard({ product }: { product: Product }) {
  const [quantity, setQuantity] = useState(1)
  const [selectedSize, setSelectedSize] = useState<string | null>(null)
  // Bumped on each heart tap to replay its animation; `heartAdded` picks pop or deflate.
  const [heartTaps, setHeartTaps] = useState(0)
  const [heartAdded, setHeartAdded] = useState(false)
  const { addToCart, toggleWishlist, isWishlisted } = useCart()
  const { showToast } = useUi()

  // Derived server-side from published reviews and carried on the product, so
  // there is no per-render localStorage read and no invented default.
  const rating = product.rating

  const wishlisted = isWishlisted(product.slug)
  // Selected quality tier drives the price, quantity cap, and add-to-cart.
  const activeVariant = product.variants.find((v) => v.size === selectedSize) ?? getDefaultVariant(product)
  const variantInStock = activeVariant.stock > 0
  const hasMultipleSizes = product.variants.length > 1
  const comingSoon = product.status === 'coming-soon'
  const totalStock = product.variants.reduce((acc, v) => acc + v.stock, 0)

  const handleAddToCart = () => {
    if (!variantInStock || comingSoon) return
    addToCart(
      { productSlug: product.slug, name: product.name, price: activeVariant.price, imageSrc: product.imageSrc, size: activeVariant.size },
      quantity,
    )
    showToast(`${product.name} added to your cart`)
    track('add_to_cart', { product: product.slug, name: product.name, variant: activeVariant.size, quantity, value: activeVariant.price * quantity, source: 'product_card' })
    setQuantity(1)
  }

  const handleBuyNow = () => {
    if (!variantInStock || comingSoon) return
    addToCart(
      { productSlug: product.slug, name: product.name, price: activeVariant.price, imageSrc: product.imageSrc, size: activeVariant.size },
      quantity,
    )
    track('add_to_cart', { product: product.slug, name: product.name, variant: activeVariant.size, quantity, value: activeVariant.price * quantity, source: 'product_card_buy_now' })
    navigate('/checkout')
  }

  // Roving arrow-key navigation for the tier picker, as ARIA radiogroup requires.
  const handleTierKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
    if (!keys.includes(e.key)) return
    e.preventDefault()
    const selectable = product.variants.filter((v) => v.stock > 0)
    if (selectable.length === 0) return
    const current = selectable.findIndex((v) => v.size === activeVariant.size)
    const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown'
    const next = (current + (forward ? 1 : -1) + selectable.length) % selectable.length
    setSelectedSize(selectable[next].size)
    setQuantity(1)
  }

  const handleWishlist = () => {
    setHeartAdded(!wishlisted)
    setHeartTaps((n) => n + 1)
    toggleWishlist(product.slug)
    showToast(wishlisted ? `${product.name} removed from your wishlist` : `${product.name} saved to your wishlist`)
    track('wishlist_toggle', { product: product.slug })
  }

  return (
    <div className="group w-full bg-white rounded-2xl border border-[#1b261b]/10 overflow-hidden flex flex-col transition-all duration-500 hover:shadow-[0_12px_30px_rgba(27,38,27,0.06)] hover:-translate-y-1">
      {/* ── Image area ── */}
      <ProductCardGallery product={product}>
        {/* Badges */}
        <div className="absolute top-3.5 left-3.5 z-20 flex flex-col items-start gap-2">
          {comingSoon ? (
            // Outlined, unlike the solid badges on teas that can be bought now.
            <span className="inline-flex items-center gap-1.5 bg-white/90 backdrop-blur-sm border border-[#1b261b]/30 text-[#1b261b] text-[11px] font-mono font-bold tracking-widest uppercase px-3 py-1.5 rounded-md">
              <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v4l2.5 2" /></svg>
              Coming Soon
            </span>
          ) : (
            <>
              {product.harvestLabel && (
                <span className="bg-[#1b261b] text-white text-[11px] font-mono font-bold tracking-widest uppercase px-3 py-1.5 rounded-md">
                  {product.harvestLabel}
                </span>
              )}
              {totalStock > 0 && (
                <span className="bg-white/90 border border-[#b0782e]/40 text-[#b0782e] text-[11px] font-mono font-bold tracking-widest uppercase px-3 py-1.5 rounded-md">
                  {isBestSeller(product) ? 'Best selling' : 'Limited lot'}
                </span>
              )}
            </>
          )}
        </div>

        {/* Wishlist Heart */}
        <button
          onClick={handleWishlist}
          aria-label={wishlisted ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          aria-pressed={wishlisted}
          className={`absolute top-2 right-2 z-20 w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-all duration-300 cursor-pointer border ${
            wishlisted
              ? 'bg-[#8bb56e] text-white border-[#8bb56e]'
              : 'bg-white/85 text-[#1b261b] border-white/40 hover:bg-white'
          }`}
        >
          <svg
            key={heartTaps}
            aria-hidden="true"
            className={`w-4 h-4 ${heartTaps === 0 ? '' : heartAdded ? 'heart-pop' : 'heart-unpop'}`}
            viewBox="0 0 24 24"
            fill={wishlisted ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
          </svg>
          {heartAdded && <HeartBurst pop={heartTaps} radius={28} />}
        </button>

      </ProductCardGallery>

      {/* ── Info block ── */}
      <div className="p-5 md:p-6 flex flex-col flex-grow">
        {/* Category above the tea's name ("FIRST FLUSH" / "Morning Dew"), then
            price straight under it: the name takes only the lines it needs, so a
            short name leaves no empty gap. The label row keeps its height when a
            tea has no category. */}
        <span className="text-[11px] font-mono tracking-[0.12em] uppercase text-[#4a7333] mb-1 min-h-[1lh] whitespace-nowrap overflow-hidden text-ellipsis">
          {varietyOf(product)}
        </span>
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <Link to={`/product/${product.slug}`} className="min-w-0 hover:text-[#4a7333] transition-colors">
            <h3 className="text-[#1b261b] text-lg lg:text-xl font-bold font-sans tracking-wide leading-snug line-clamp-2" title={product.name}>{teaNameOf(product)}</h3>
          </Link>
          {product.premium && <PremiumTag />}
        </div>
        <div className="flex items-center h-8 mb-1">
          {comingSoon ? (
            <span className="text-[11px] font-mono uppercase tracking-wider bg-[#8bb56e]/10 text-[#4a7333] px-2.5 py-1 rounded-full whitespace-nowrap">
              Price coming soon
            </span>
          ) : (
            <PriceTag price={activeVariant.price} compareAtPrice={activeVariant.compareAtPrice} />
          )}
        </div>

        {/* Star rating, only when real reviews exist. */}
        {rating.count > 0 && (
          <div className="flex items-center gap-2 mb-2">
            <div
              role="img"
              className="flex gap-0.5 text-[#4a7333] text-xs"
              aria-label={`Rated ${rating.average} out of 5 stars from ${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}`}
            >
              {[...Array(5)].map((_, i) => (
                <svg key={i} aria-hidden="true" className="w-3 h-3" viewBox="0 0 20 20" fill={i < Math.round(rating.average) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10 1.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L10 15l-5.3 2.6 1-5.8L1.5 7.7l5.9-.9L10 1.5z" />
                </svg>
              ))}
            </div>
            <span className="text-[11px] font-mono text-[#4a584a]">
              {rating.average} · {rating.count} {rating.count === 1 ? 'review' : 'reviews'}
            </span>
          </div>
        )}

        {/* A short description, two lines on every card so the rows line up. */}
        <p className="text-[13px] text-[#4a584a] leading-relaxed line-clamp-2 min-h-[2lh] mb-3.5">{product.description}</p>

        {/* Tasting-note chips */}
        {product.tastingNotes && product.tastingNotes.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {product.tastingNotes.map((note) => (
              <span key={note} className="border border-[#1b261b]/15 rounded-full px-2.5 sm:px-3 py-1 text-[11px] text-[#4a584a] whitespace-nowrap">
                {note}
              </span>
            ))}
          </div>
        )}

        {/* Size picker. Rich brewing information is available in the product view. */}
        {!comingSoon && hasMultipleSizes && (
          <div className="mb-4">
            <span className="block text-[11px] font-mono tracking-[0.2em] uppercase text-[#4a584a] mb-1.5">Size</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Size" onKeyDown={handleTierKeys}>
              {product.variants.map((v) => {
                const selected = v.size === activeVariant.size
                const soldOut = v.stock <= 0
                return (
                  <button
                    key={v.size}
                    role="radio"
                    aria-checked={selected}
                    // Roving tabindex: the group is one tab stop, arrows move within it.
                    tabIndex={selected ? 0 : -1}
                    disabled={soldOut}
                    onClick={() => {
                      setSelectedSize(v.size)
                      setQuantity(1)
                    }}
                    className={`text-[11px] font-semibold px-3 py-2 rounded-full border transition-all cursor-pointer whitespace-nowrap ${
                      soldOut
                        ? 'border-[#1b261b]/10 text-[#4a584a] line-through cursor-not-allowed bg-[#f9faf7]'
                        : selected
                        ? 'border-[#1b261b] bg-[#1b261b] text-white'
                        : 'border-[#1b261b]/15 bg-white text-[#1b261b] hover:border-[#8bb56e]'
                    }`}
                  >
                    {v.size.split(' · ')[0]} · {formatINR(v.price)}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Quantity & CTA row */}
        <div className="flex flex-row gap-2 items-stretch h-11 mt-auto">
          {!comingSoon && (
            <div className="flex items-center justify-between border border-[#1b261b]/20 rounded-lg px-3 py-2 w-24 sm:w-28 bg-white flex-shrink-0">
              <button
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="text-[#1b261b] hover:text-[#4a7333] font-bold text-lg leading-none transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center -mx-2 -my-2 cursor-pointer"
                aria-label="Decrease quantity"
              >
                −
              </button>
              <span className="text-[#1b261b] font-mono text-sm font-semibold select-none">{quantity}</span>
              <button
                onClick={() => setQuantity((q) => Math.min(q + 1, activeVariant.stock))}
                className="text-[#1b261b] hover:text-[#4a7333] font-bold text-lg leading-none transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center -mx-2 -my-2 cursor-pointer"
                aria-label="Increase quantity"
              >
                +
              </button>
            </div>
          )}
          {comingSoon || !variantInStock ? (
            <button
              disabled
              className="flex-grow whitespace-nowrap text-[11px] font-bold tracking-normal uppercase py-3 px-2 rounded-lg bg-[#1b261b]/10 text-[#4a584a] cursor-not-allowed"
            >
              {comingSoon ? 'Coming Soon' : 'Sold Out'}
            </button>
          ) : (
            <AnimatedAddToCartButton
              onClick={handleAddToCart}
              // The toast already announces the add through its own live region.
              announcement={null}
              className="flex-grow h-full"
              // Matches the Buy now button beside it (rounded-lg).
              radius={8}
              labelClassName="text-[11px] font-bold tracking-normal uppercase"
            />
          )}
          {!comingSoon && variantInStock && (
            <button
              onClick={handleBuyNow}
              className="flex items-center justify-center text-center whitespace-nowrap border border-[#1b261b]/25 px-3 rounded-lg text-[11px] font-bold tracking-normal uppercase text-[#1b261b] transition-colors hover:border-[#4a7333] hover:text-[#4a7333]"
            >
              Buy now
            </button>
          )}
        </div>

      {/* Footer microcopy */}
        <p className="text-[11px] text-[#4a584a] text-center mt-3 whitespace-nowrap overflow-hidden text-ellipsis">
          {comingSoon
            ? 'Arriving with the next harvest'
            : `Free shipping over ${formatINR(FREE_SHIPPING_THRESHOLD)}`}
        </p>
      </div>
    </div>
  )
}
