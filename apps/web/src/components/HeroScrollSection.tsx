import ScrollExpand from './ScrollExpand'
import StorySection from './StorySection'
import ThreePillarsSection from './ThreePillarsSection'
import CanisterShowcaseSection from './CanisterShowcaseSection'
import { HOME_JAR_SHOWCASE } from '../lib/features'
import ProductsSection from './ProductsSection'
import PackagingNotice from './PackagingNotice'
import PackageShowcaseSection from './PackageShowcaseSection'
import TestimonialsSection from './TestimonialsSection'
import PhilosophyQuoteSection from './PhilosophyQuoteSection'
import StatsBarSection from './StatsBarSection'
import TrustBadgesSection from './TrustBadgesSection'
import NewsletterSection from './NewsletterSection'
import GoogleReviewsSection from './GoogleReviewsSection'
import ProductFaq from './ProductFaq'
import Footer from './Footer'

/**
 * HeroScrollSection
 *
 * The cinematic section that replaces the post-parallax black screen.
 * Uses ScrollExpand for full-screen pinned expand with a rich component-based content reveal.
 */
export default function HeroScrollSection() {
  return (
    <div className="relative bg-black">
      {/* ── Primary: window-pinned expand with content reveal ── */}
      <ScrollExpand
        src="/hero-1920.webp"
        alt="Hand-picked single-origin Darjeeling tea leaves at an Elegant Sip garden"
        title="Single-Origin Darjeeling Tea"
        scrollHint="Scroll"
        useWindowScroll
      >
        {/* Content revealed after the frame fully expands (Light Theme) */}
        <div className="relative z-20 bg-[#f9faf7] overflow-hidden">
          {/* Gradient transition from transparent video to solid light paper */}
          <div className="h-32 bg-gradient-to-b from-transparent to-[#f9faf7]" />

          <StorySection />
          <ThreePillarsSection />
          {/* Hidden for now (lib/features.ts) */}
          {HOME_JAR_SHOWCASE && <CanisterShowcaseSection />}
          <ProductsSection notice={<PackagingNotice className="mb-8 md:mb-12" />} />
          <PackageShowcaseSection />
          <TestimonialsSection />
          <PhilosophyQuoteSection />
          <StatsBarSection />
          <TrustBadgesSection />
          <GoogleReviewsSection />
          <NewsletterSection />
          {/* Short FAQ, with "See all FAQs" on to /faq */}
          <ProductFaq className="px-6 md:px-12 py-16 md:py-24" />
          <Footer />
        </div>
      </ScrollExpand>
    </div>
  )
}
