import { useGardens } from '../lib/useGardens'

/** "From <garden> · <region>" under a product's name, only when staff have linked it to a garden. */
export default function ProductGardenLine({ productSlug }: { productSlug: string }) {
  const garden = useGardens().find((g) => g.productSlugs.includes(productSlug))
  if (!garden) return null
  return (
    <p className="mb-4 text-xs font-mono tracking-wide text-[#4a584a]">
      From {garden.name} · {garden.region}
    </p>
  )
}
