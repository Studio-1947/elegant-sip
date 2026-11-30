/**
 * The "Premium" tag beside a tea's name on product cards, for teas marked
 * premium in the admin. `small` suits the narrow two-up tiles on phones.
 */
export default function PremiumTag({ small = false }: { small?: boolean }) {
  return (
    <span
      className={`inline-flex flex-shrink-0 items-center rounded-full border border-[#b0782e]/40 bg-[#fdf6ea] font-mono font-bold uppercase text-[#9a6522] ${
        small ? 'mt-0.5 px-1.5 py-px text-[9px] tracking-wider' : 'mt-1 px-2 py-0.5 text-[10px] tracking-widest'
      }`}
    >
      Premium
    </span>
  )
}
