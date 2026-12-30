import { describe, expect, it } from 'vitest'
import { INDIAN_STATES, canonicalState } from './indianStates.js'

describe('canonicalState', () => {
  it('knows all 36 states and union territories by their official names, in any case', () => {
    expect(INDIAN_STATES).toHaveLength(36)
    for (const s of INDIAN_STATES) expect(canonicalState(`  ${s.toUpperCase()} `)).toBe(s)
  })

  it('maps common older and short spellings', () => {
    expect(canonicalState('Orissa')).toBe('Odisha')
    expect(canonicalState('New  Delhi')).toBe('Delhi')
    expect(canonicalState('Pondicherry')).toBe('Puducherry')
    expect(canonicalState('Jammu & Kashmir')).toBe('Jammu and Kashmir')
  })

  it('does not guess at anything else', () => {
    expect(canonicalState('Narnia')).toBeNull()
    expect(canonicalState('')).toBeNull()
    expect(canonicalState(null)).toBeNull()
  })
})
