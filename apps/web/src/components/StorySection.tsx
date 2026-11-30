import { useScrollReveal } from '../lib/useScrollReveal'
import BlurText from './BlurText'
import SkeletonImage from './SkeletonImage'

const PROMISES = [
  {
    title: 'Direct-from-Garden',
    eyebrow: 'No Auction Middlemen',
    text: 'We source straight from small tea estates and growers, cutting out auction houses so more value reaches the people who actually grow the leaf.',
  },
  {
    title: 'Single-Origin',
    eyebrow: 'Darjeeling Sourced',
    text: 'Every batch is sourced from the tea gardens of the Darjeeling hills, presented in its pure, unblended form.',
  },
  {
    title: 'Freshly Packed',
    eyebrow: 'Harvest to Doorstep',
    text: 'We ship close to harvest instead of sitting in warehouses for months, so what you get is closer to how it tasted in the garden.',
  },
]

/**
 * "Where every leaf tells a story" as one section: the heading and intro, the
 * harvest photo, and the three promises on a card that overlaps the photo's
 * lower edge (a numbered list under it on phones and tablets).
 */
export default function StorySection() {
  // The heading animates itself (BlurText), so it is left out of the fade-up.
  const introRef = useScrollReveal<HTMLDivElement>({ target: ':scope > :not(h2)' })
  const cardsRef = useScrollReveal<HTMLDivElement>({ target: ':scope > div' })

  return (
    <section className="pt-16 pb-16 md:pb-24">
      <div ref={introRef} className="px-6 md:px-16 lg:px-24 max-w-6xl mx-auto text-center mb-10 md:mb-14">
        <p className="text-[#4a7333] text-xs font-mono tracking-[0.35em] uppercase mb-6">
          <span className="lg:hidden">Our Promise</span>
          <span className="hidden lg:inline">Est. 2024 · Single Origin · Hand-Crafted</span>
        </p>
        <h2 className="text-[#1b261b] text-4xl md:text-6xl lg:text-7xl font-bold uppercase tracking-tight leading-[1.1] mb-8">
          <BlurText as="span" text="Where Every Leaf" delay={120} className="justify-center" />
          <BlurText as="span" text="Tells a Story" delay={120} className="justify-center text-[#4a7333]" />
        </h2>
        <p className="text-[#4a584a] text-base md:text-lg max-w-2xl mx-auto leading-relaxed font-light">
          Elegant Sip is more than a tea brand. It's a sensory journey from the
          mist-covered highlands to your cup. We buy single-origin leaves straight
          from the garden, and never blend across estates.
        </p>
      </div>

      {/* The harvest, full width. The photo's white background is multiplied into
          the page colour, so photo and section read as one surface. */}
      <div className="w-full overflow-hidden bg-[#f9faf7]">
        <SkeletonImage
          src="/harvest.webp"
          alt="Tea pluckers at work in a Darjeeling garden at harvest"
          loading="lazy"
          width={2560}
          height={1178}
          className="w-full h-auto block object-cover mix-blend-multiply"
        />
      </div>

      {/* Phone & tablet: numbered promise list under the photo */}
      <div className="lg:hidden px-6 md:px-16 max-w-2xl mx-auto mt-4">
        {PROMISES.map((item, i) => (
          <div key={item.title} className="flex gap-6 py-7 border-b border-[#1b261b]/10 last:border-b-0">
            <span className="text-[#4a7333] font-mono font-bold text-sm pt-0.5">0{i + 1}</span>
            <div>
              <BlurText as="h3" text={item.title} delay={80} className="text-[#1b261b] text-lg font-bold tracking-tight mb-1" />
              <p className="text-[#4a7333] text-[11px] font-mono font-bold tracking-[0.2em] uppercase mb-3">{item.eyebrow}</p>
              <p className="text-sm text-[#4a584a] leading-relaxed">{item.text}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop: the promises on one card, overlapping the photo's lower edge */}
      <div className="hidden lg:block px-24 max-w-6xl mx-auto -mt-28 relative z-10">
        <div
          ref={cardsRef}
          className="grid grid-cols-3 grid-rows-[auto_auto_auto] gap-y-2 rounded-2xl border border-[#1b261b]/10 bg-white shadow-[0_20px_60px_rgba(27,38,27,0.12)]"
        >
          {PROMISES.map((item, i) => (
            <div
              key={item.title}
              className={`p-8 text-left row-span-3 grid grid-rows-subgrid ${i < PROMISES.length - 1 ? 'border-r border-[#1b261b]/10' : ''}`}
            >
              <BlurText as="span" text={item.title} delay={80} className="text-[#1b261b] text-3xl font-bold tracking-tight" />
              <h3 className="text-base font-bold text-[#1b261b]">{item.eyebrow}</h3>
              <p className="text-xs text-[#4a584a] leading-relaxed">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
