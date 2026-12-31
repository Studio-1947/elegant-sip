import { describe, expect, it } from 'vitest'
import { INDIAN_STATES } from '@elegantsip/shared/indianStates'
import { parseOutline } from './IndiaMap'
import file from '../../../../../public/maps/india.svg?raw'

/* The map file shipped in public/maps: every state and union territory drawn, each once, nothing unmatched. */

describe('India map outline', () => {
  it('matches every region of the shipped file to exactly one state or union territory', () => {
    const loaded = parseOutline(file)
    if (loaded.status !== 'ready') throw new Error('The map file did not load')
    const states = loaded.outline.regions.map((r) => r.state)
    expect(states.filter((s) => s === null)).toHaveLength(0)
    expect([...new Set(states)].sort()).toEqual([...INDIAN_STATES].sort())
    expect(states).toHaveLength(INDIAN_STATES.length)
  })

  it('treats the app page, served when the file is missing, as no map', () => {
    expect(parseOutline('<!doctype html><html><body></body></html>').status).toBe('missing')
    expect(parseOutline('').status).toBe('missing')
  })
})
