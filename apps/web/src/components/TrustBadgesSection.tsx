const BADGES = [
  {
    title: 'Free Shipping',
    text: 'On all orders of ₹1,000 or more, anywhere in India.',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
      </svg>
    ),
  },
  {
    title: 'Freshness Guarantee',
    text: 'Packed in small batches within weeks of harvest.',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    title: 'More About Our Tea',
    text: 'Where each tea grows, how it is made, and the gardens we buy from.',
    href: '/gardens',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 19C5 10 11 5 20 4c-1 9-6 15-15 15zM5 19l9-9" />
      </svg>
    ),
  },
]

import { Link } from '../lib/router'
import { useScrollReveal } from '../lib/useScrollReveal'

export default function TrustBadgesSection() {
  const gridRef = useScrollReveal<HTMLDivElement>({ target: ':scope > div' })
  const badges = BADGES

  return (
    <section className="hidden md:block px-6 md:px-12 lg:px-16 pb-32 max-w-[1400px] mx-auto">
      <div ref={gridRef} className={`grid grid-cols-1 sm:grid-cols-2 gap-6 lg:grid-cols-3`}>
        {badges.map((badge) => {
          const body = (
            <>
              <div className="bg-[#8bb56e]/10 p-3 rounded-xl text-[#4a7333]">{badge.icon}</div>
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wide mb-1.5">{badge.title}</h3>
                <p className="text-[11px] text-[#4a584a] leading-relaxed">{badge.text}</p>
                {'href' in badge && (
                  <span className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#4a7333]">
                    Learn more <span aria-hidden="true">→</span>
                  </span>
                )}
              </div>
            </>
          )
          const card = 'bg-white border border-[#1b261b]/10 rounded-2xl p-6 flex flex-col items-start gap-4 transition-shadow hover:shadow-[0_8px_24px_rgba(27,38,27,0.05)]'
          return 'href' in badge && badge.href ? (
            <div key={badge.title} className="flex">
              <Link to={badge.href} className={`${card} w-full hover:border-[#4a7333]/40`}>
                {body}
              </Link>
            </div>
          ) : (
            <div key={badge.title} className={card}>
              {body}
            </div>
          )
        })}
      </div>
    </section>
  )
}
