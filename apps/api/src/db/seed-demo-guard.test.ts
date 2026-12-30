import { describe, expect, it } from 'vitest'
import { demoSeedRefusal } from './seed-demo-guard.js'

describe('demo seed guard', () => {
  it('refuses production, whatever the database', () => {
    expect(demoSeedRefusal({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@localhost/x' })).toMatch(/production/)
  })

  it('refuses any database that is not on this machine or the compose network', () => {
    expect(demoSeedRefusal({ DATABASE_URL: 'postgres://u:p@db.elegantsip.in:5432/elegantsip' })).toMatch(/not a local database/)
    expect(demoSeedRefusal({ DATABASE_URL: 'postgres://u:p@10.0.0.5/x' })).toMatch(/not a local database/)
    expect(demoSeedRefusal({ DATABASE_URL: 'not a url' })).toMatch(/could not be read/)
  })

  it('allows a local database in development', () => {
    expect(demoSeedRefusal({ NODE_ENV: 'development', DATABASE_URL: 'postgres://u:p@localhost:5432/x' })).toBeNull()
    expect(demoSeedRefusal({ DATABASE_URL: 'postgres://u:p@postgres:5432/x' })).toBeNull()
    expect(demoSeedRefusal({})).toBeNull()
  })
})
