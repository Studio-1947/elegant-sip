import { type CartItem } from '../CartContext'
import { TAX_RATE } from '../../lib/pricing'
import { formatINR } from '../../lib/currency'

interface CheckoutSummaryProps {
  cart: CartItem[]
  subtotal: number
  discount: number
  coupon: string | null
  shippingFee: number
  estimatedTax: number
  finalTotal: number
  /** Hidden when the store has online payments switched off, so we never promise Razorpay. */
  paymentsAvailable?: boolean | null
}

/** Sticky order-summary sidebar on the checkout page. */
export default function CheckoutSummary({ cart, subtotal, discount, coupon, shippingFee, estimatedTax, finalTotal, paymentsAvailable }: CheckoutSummaryProps) {
  return (
    <div className="bg-white border border-[#1b261b]/10 rounded-2xl p-6 md:p-8 shadow-[0_12px_40px_rgba(27,38,27,0.04)] lg:sticky lg:top-28">
      <h2 className="text-lg font-bold uppercase tracking-wide border-b border-[#1b261b]/10 pb-4 mb-6">Order Summary</h2>
      <div className="space-y-3 text-xs mb-6">
        {cart.map((item) => (
          <div key={`${item.productSlug}__${item.size}`} className="flex justify-between gap-3">
            <span className="text-[#4a584a]">{item.name} <span className="text-[#4a584a]">({item.size}) × {item.quantity}</span></span>
            <span className="font-mono font-semibold">{formatINR(item.price * item.quantity)}</span>
          </div>
        ))}
      </div>
      <div className="space-y-2.5 text-xs border-t border-[#1b261b]/10 pt-4">
        <div className="flex justify-between text-[#4a584a]">
          <span>Subtotal</span>
          <span className="font-mono">{formatINR(subtotal)}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-[#4a7333]">
            <span>Discount ({coupon})</span>
            <span className="font-mono">−{formatINR(discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-[#4a584a]">
          <span>Shipping</span>
          <span className="font-mono">{shippingFee === 0 ? 'Free' : formatINR(shippingFee)}</span>
        </div>
        <div className="border-t border-[#1b261b]/10 pt-3 mt-3 flex justify-between text-base font-bold">
          <span>Total</span>
          <span className="font-mono">{formatINR(finalTotal)}</span>
        </div>
        <div className="flex justify-between text-[11px] text-[#4a584a]">
          <span>Includes GST ({Math.round(TAX_RATE * 100)}%)</span>
          <span className="font-mono">{formatINR(estimatedTax)}</span>
        </div>
      </div>
      {paymentsAvailable !== false && (
        <div className="mt-5 rounded-xl border border-[#1b261b]/10 bg-[#f9faf7] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#4a584a]">
              <svg className="w-3 h-3 flex-shrink-0 text-[#4a7333]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
              </svg>
              Secured by
            </span>
            <RazorpayWordmark />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <UpiChip />
            <GPayChip />
            <PhonePeChip />
            <PaytmChip />
          </div>
          <p className="mt-2.5 text-[10px] leading-relaxed text-[#4a584a]">
            UPI, cards, net banking and wallets. You&rsquo;ll pay in the secure Razorpay window after placing the order.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * Payment marks. Razorpay and UPI use the official artwork (Razorpay's own logo
 * asset and NPCI's UPI logo, cropped to the letters + fast-forward arrows the
 * brand guidelines allow for space-constrained placements).
 */

function RazorpayWordmark() {
  return <img src="/razorpay-logo.svg" alt="Razorpay" width={75} height={16} className="h-4 w-auto" />
}

const chipClass = 'inline-flex items-center gap-1 rounded-md border border-[#1b261b]/10 bg-white px-1.5 py-1 leading-none'

function UpiChip() {
  return (
    <span className={chipClass}>
      <img src="/upi-logo.svg" alt="UPI" width={44} height={12} className="h-3 w-auto" />
    </span>
  )
}

function GPayChip() {
  return (
    <span className={chipClass} aria-label="Google Pay">
      <img src="/google-g.svg" alt="" width={11} height={11} className="w-[11px] h-[11px]" />
      <span className="text-[10px] font-semibold tracking-tight text-[#5f6368]">Pay</span>
    </span>
  )
}

function PhonePeChip() {
  return (
    <span className={chipClass} aria-label="PhonePe">
      <span aria-hidden="true" className="flex h-[14px] w-[14px] items-center justify-center rounded-full bg-[#5f259f] text-[8px] font-bold leading-none text-white">
        पे
      </span>
      <span className="text-[10px] font-semibold tracking-tight text-[#5f259f]">PhonePe</span>
    </span>
  )
}

function PaytmChip() {
  return (
    <span className={chipClass} aria-label="Paytm">
      <span className="text-[10px] font-bold tracking-tight">
        <span className="text-[#002970]">Pay</span>
        <span className="text-[#00baf2]">tm</span>
      </span>
    </span>
  )
}
