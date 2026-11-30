import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Product } from '../data/products'
import ProductCardGallery from './ProductCardGallery'

// Every card counts as on screen, so its extra photos are fetched.
class SeenObserver {
  constructor(private cb: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }])
  }
  disconnect() {}
}

const product = (slug: string, photos: number) =>
  ({
    slug,
    name: slug,
    imageSrc: `/products/${slug}.webp`,
    images: Array.from({ length: photos - 1 }, (_, i) => `/products/${slug}-${i + 2}.webp`),
  }) as unknown as Product

/** Which photo each card shows, read from its dots. */
const shown = (card: HTMLElement) => within(card).getAllByRole('button').findIndex((b) => b.getAttribute('aria-current') === 'true')

// jsdom has no PointerEvent: a stand-in that keeps pointerType.
class FakePointerEvent extends MouseEvent {
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.pointerType = init.pointerType ?? ''
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('PointerEvent', FakePointerEvent)
  vi.stubGlobal('IntersectionObserver', SeenObserver)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const mouse = { pointerType: 'mouse' }
const box = (card: HTMLElement) => card.firstElementChild as HTMLElement

describe('product card photos', () => {
  it('show only the featured photo while nobody hovers', () => {
    render(<div data-testid="a"><ProductCardGallery product={product('first-flush', 3)} /></div>)
    const a = screen.getByTestId('a')
    act(() => vi.advanceTimersByTime(20000))
    expect(shown(a)).toBe(0)
  })

  it('step through the photos while the mouse is over the card, and go back on leaving', () => {
    render(
      <>
        <div data-testid="a"><ProductCardGallery product={product('first-flush', 3)} /></div>
        <div data-testid="b"><ProductCardGallery product={product('golden-needle', 3)} /></div>
      </>,
    )
    const a = screen.getByTestId('a')
    const b = screen.getByTestId('b')
    fireEvent.pointerOver(box(a), mouse)
    expect(shown(a)).toBe(1)
    act(() => vi.advanceTimersByTime(1500))
    expect(shown(a)).toBe(2)
    act(() => vi.advanceTimersByTime(1500))
    expect(shown(a)).toBe(0)
    // The other card stays still.
    expect(shown(b)).toBe(0)
    fireEvent.pointerOut(box(a), { ...mouse, relatedTarget: document.body })
    act(() => vi.advanceTimersByTime(1500))
    expect(shown(a)).toBe(0)
  })

  it('ignore a touch "hover", but let a dot pick a photo', () => {
    render(<div data-testid="a"><ProductCardGallery product={product('first-flush', 3)} /></div>)
    const a = screen.getByTestId('a')
    fireEvent.pointerOver(box(a), { pointerType: 'touch' })
    act(() => vi.advanceTimersByTime(3000))
    expect(shown(a)).toBe(0)
    fireEvent.click(within(a).getByRole('button', { name: 'Show image 3' }))
    expect(shown(a)).toBe(2)
  })
})
