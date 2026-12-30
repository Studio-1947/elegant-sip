import { describe, expect, it } from 'vitest'
import { daysOfStock, momentumOf } from './products.js'

describe('momentumOf', () => {
  it('calls a small base rather than a percentage', () => {
    expect(momentumOf(40, 4)).toEqual({ momentum: 'small-base', changePercent: null })
    expect(momentumOf(3, 30)).toEqual({ momentum: 'small-base', changePercent: null })
    expect(momentumOf(0, 0).momentum).toBe('small-base')
  })
  it('reads rising, falling and steady around a 10% band', () => {
    expect(momentumOf(11, 10)).toEqual({ momentum: 'rising', changePercent: 10 })
    expect(momentumOf(9, 10)).toEqual({ momentum: 'falling', changePercent: -10 })
    expect(momentumOf(105, 100)).toEqual({ momentum: 'steady', changePercent: 5 })
  })
})

describe('daysOfStock', () => {
  it('divides stock by the 30-day rate, rounding down', () => {
    expect(daysOfStock(20, 30)).toBe(20)
    expect(daysOfStock(10, 7)).toBe(42)
    expect(daysOfStock(0, 12)).toBe(0)
  })
  it('gives no estimate without recent sales or a pack', () => {
    expect(daysOfStock(50, 0)).toBeNull()
    expect(daysOfStock(null, 10)).toBeNull()
  })
})
