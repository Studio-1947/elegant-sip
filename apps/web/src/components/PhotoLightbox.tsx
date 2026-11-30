import { createPortal } from 'react-dom'
import { useDialog } from '../lib/useDialog'

export interface LightboxPhoto {
  src: string
  alt: string
}

/**
 * Photos, large, over the page: ✕, Escape or a click outside closes it; arrows
 * (and the arrow keys) step through them. Drawn on <body>: the homepage's
 * content sits inside a transformed container, which would otherwise trap a
 * fixed layer inside it. Used for product photos and Google review photos.
 */
export default function PhotoLightbox({
  photos,
  index,
  onIndex,
  onClose,
  caption,
  label,
}: {
  photos: LightboxPhoto[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
  /** Shown under the photo, e.g. the reviewer's name. */
  caption?: string
  /** What the dialog is, e.g. "Golden Needle photos". */
  label: string
}) {
  // Focus trap, focus restoration, Escape and scroll lock.
  const dialogRef = useDialog(true, onClose)
  const many = photos.length > 1
  const step = (delta: number) => onIndex((index + delta + photos.length) % photos.length)
  const photo = photos[index]
  if (!photo) return null

  return createPortal(
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-10"
      onKeyDown={(e) => {
        if (!many) return
        if (e.key === 'ArrowLeft') step(-1)
        if (e.key === 'ArrowRight') step(1)
      }}
    >
      <div className="absolute inset-0 bg-[#060b08]/90 backdrop-blur-sm cursor-pointer" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`${label}: photo ${index + 1} of ${photos.length}`} className="relative z-10 flex flex-col items-center max-w-5xl w-full">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo"
          className="absolute -top-2 right-0 md:-top-4 md:-right-4 z-20 w-11 h-11 rounded-full bg-white/90 text-[#1b261b] flex items-center justify-center text-lg font-bold shadow-sm hover:bg-white transition-colors cursor-pointer"
        >
          ✕
        </button>
        <div className="relative w-full flex items-center justify-center">
          <img
            key={photo.src}
            src={photo.src}
            alt={photo.alt}
            className="max-h-[80vh] max-w-full w-auto h-auto rounded-xl object-contain shadow-2xl bg-white"
          />
          {many && (
            <>
              <LightboxArrow direction="prev" onClick={() => step(-1)} />
              <LightboxArrow direction="next" onClick={() => step(1)} />
            </>
          )}
        </div>
        {(caption || many) && (
          <p className="mt-4 text-xs font-mono uppercase tracking-wider text-white/70" aria-live="polite">
            {caption}
            {caption && many && ' · '}
            {many && `${index + 1} of ${photos.length}`}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** The product gallery's arrows, for the lightbox. */
function LightboxArrow({ direction, onClick }: { direction: 'prev' | 'next'; onClick: () => void }) {
  const prev = direction === 'prev'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={prev ? 'Previous photo' : 'Next photo'}
      className={`absolute top-1/2 -translate-y-1/2 ${prev ? 'left-2 md:-left-6' : 'right-2 md:-right-6'} z-10 w-11 h-11 rounded-full bg-white/90 border border-[#1b261b]/10 text-[#1b261b] flex items-center justify-center shadow-sm hover:bg-white transition-colors cursor-pointer`}
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d={prev ? 'M15 18l-6-6 6-6' : 'M9 6l6 6-6 6'} />
      </svg>
    </button>
  )
}
