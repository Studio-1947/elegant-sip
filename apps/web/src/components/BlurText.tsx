import type { CSSProperties } from 'react'

/*
 * Headings used to blur and drift into place word by word. That animation was
 * removed: text should be sharp the moment the page paints, and a heading that
 * arrives half-blurred is harder to read, not more polished. The component and
 * its props stay so the ~20 callers do not need to change.
 */

interface BlurTextProps {
  text?: string
  /** Accepted for compatibility; no longer used. */
  delay?: number
  /** Accepted for compatibility; no longer used. */
  animateBy?: 'words' | 'letters'
  /** Accepted for compatibility; no longer used. */
  direction?: 'top' | 'bottom'
  /** Accepted for compatibility; no longer used. */
  threshold?: number
  /** Accepted for compatibility; no longer used. */
  rootMargin?: string
  /** Accepted for compatibility; no longer used. */
  animationFrom?: unknown
  /** Accepted for compatibility; no longer used. */
  animationTo?: unknown
  /** Accepted for compatibility; no longer used. */
  onAnimationComplete?: () => void
  /** Accepted for compatibility; no longer used. */
  stepDuration?: number
  className?: string
  /** Element rendered as the wrapper. Defaults to a paragraph. */
  as?: 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'div'
  /** Lay the wrapper out inline (inline-flex) so it can flow inside a heading. */
  inline?: boolean
}

export default function BlurText({
  text = '',
  className = '',
  as = 'p',
  inline = false,
}: BlurTextProps) {
  const style: CSSProperties = { display: inline ? 'inline-flex' : 'flex', flexWrap: 'wrap' }
  const Tag = as
  return <Tag className={className} style={style}>{text}</Tag>
}
