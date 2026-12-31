import { describe, expect, it } from 'vitest'
import { maskEmail, maskPhone } from './customers.js'

describe('contact masking', () => {
  it('keeps the first letter and the domain of an email', () => {
    expect(maskEmail('rahul@gmail.com')).toBe('r•••@gmail.com')
    expect(maskEmail('a@b.co')).toBe('a•••@b.co')
    expect(maskEmail('not-an-email')).toBe('•••')
  })
  it('keeps the last four digits of a phone', () => {
    expect(maskPhone('+91 98300 12345')).toBe('•••• 2345')
    expect(maskPhone('12')).toBe('••••')
    expect(maskPhone(null)).toBeNull()
  })
})
