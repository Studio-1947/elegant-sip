import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { hash } from '@node-rs/argon2'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { orders, storeSettings } from '../db/schema-commerce.js'
import { redis } from '../lib/sessions.js'
import { invalidateStoreSettings } from '../lib/settings.js'
import { provideTestTea, retireTestTea } from '../test-fixtures.js'
import { ARGON2 } from './auth-shared.js'
import { claimKey } from './order-claim.js'

/* Adding a guest order to an account by a code emailed to the order's address.
   Mail is not configured under test, so each test plants a known code over the
   stored hash: the code itself is only ever in the email. Skips without a database. */

const SLUG = 'test-order-claim-tea'
const SIZE = '100 g'
const KNOWN_CODE = '246810'

let app: FastifyInstance
let available = true
let guestCheckoutBefore = false
let ip = 0

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  await provideTestTea(SLUG)
  const [row] = await db.select({ on: storeSettings.guestCheckoutEnabled }).from(storeSettings).where(eq(storeSettings.id, 1))
  guestCheckoutBefore = row?.on ?? false
  await db.update(storeSettings).set({ guestCheckoutEnabled: true }).where(eq(storeSettings.id, 1))
  invalidateStoreSettings()
  app = await buildApp()
  await app.ready()
})

afterAll(async () => {
  if (available) {
    await db.update(storeSettings).set({ guestCheckoutEnabled: guestCheckoutBefore }).where(eq(storeSettings.id, 1))
    await retireTestTea(SLUG)
  }
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

const remoteAddress = () => `10.31.${Math.floor(++ip / 250)}.${ip % 250}`

async function signIn() {
  const email = `claim.${randomUUID()}@example.test`
  await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: 'Claimer', email, password: 'correct-horse-battery' }, remoteAddress: remoteAddress() })
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: 'correct-horse-battery' }, remoteAddress: remoteAddress() })
  return `es_session=${login.cookies.find((c) => c.name === 'es_session')!.value}`
}

async function guestOrder(email = `guest.${randomUUID()}@example.test`) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/orders',
    remoteAddress: remoteAddress(),
    payload: {
      items: [{ productSlug: SLUG, variantSize: SIZE, quantity: 1 }],
      email,
      shipping: { name: 'Guest Buyer', line1: '1 Mall Road', city: 'Darjeeling', postalCode: '734101', state: 'West Bengal', country: 'India' },
      shippingMethod: 'standard',
    },
  })
  expect(res.statusCode).toBe(200)
  return res.json().order.number as string
}

const post = (url: string, cookie: string, payload: object) =>
  app.inject({ method: 'POST', url, headers: { cookie }, payload, remoteAddress: remoteAddress() })

async function requestCode(cookie: string, orderNumber: string) {
  const res = await post('/v1/orders/claim/request', cookie, { orderNumber })
  expect(res.statusCode).toBe(200)
  return res.json() as { challengeId: string; delivered: boolean; alreadyYours: boolean }
}

async function plantKnownCode(challengeId: string) {
  const raw = await redis.get(claimKey(challengeId))
  expect(raw).not.toBeNull()
  await redis.set(claimKey(challengeId), JSON.stringify({ ...JSON.parse(raw!), codeHash: await hash(KNOWN_CODE, ARGON2) }), 'KEEPTTL')
}

const ownerOf = async (number: string) => (await db.query.orders.findFirst({ where: eq(orders.number, number) }))?.userId ?? null

describe('adding a guest order by emailed code', () => {
  it('moves the order into the account with the right code', async () => {
    if (!available) return
    const cookie = await signIn()
    const number = await guestOrder()
    const { challengeId } = await requestCode(cookie, number.toLowerCase())
    await plantKnownCode(challengeId)

    const res = await post('/v1/orders/claim/verify', cookie, { challengeId, code: KNOWN_CODE })
    expect(res.statusCode).toBe(200)
    expect(res.json().orderNumber).toBe(number)
    const mine = await app.inject({ method: 'GET', url: '/v1/orders', headers: { cookie } })
    expect(mine.json().orders.map((o: { number: string }) => o.number)).toContain(number)

    // The code works once.
    expect((await post('/v1/orders/claim/verify', cookie, { challengeId, code: KNOWN_CODE })).statusCode).toBe(400)
    expect((await requestCode(cookie, number)).alreadyYours).toBe(true)
  })

  it('answers an unknown order like a real one, and stores nothing', async () => {
    if (!available) return
    const cookie = await signIn()
    const res = await requestCode(cookie, 'ES-19990101-ABCDEF')
    expect(res).toMatchObject({ delivered: false, alreadyYours: false })
    expect(await redis.get(claimKey(res.challengeId))).toBeNull()
  })

  it('refuses a wrong code, and ends the code after five wrong guesses', async () => {
    if (!available) return
    const cookie = await signIn()
    const number = await guestOrder()
    const { challengeId } = await requestCode(cookie, number)
    await plantKnownCode(challengeId)
    for (let i = 0; i < 5; i++) {
      expect((await post('/v1/orders/claim/verify', cookie, { challengeId, code: '000000' })).statusCode).toBe(400)
    }
    expect((await post('/v1/orders/claim/verify', cookie, { challengeId, code: KNOWN_CODE })).statusCode).toBe(400)
    expect(await ownerOf(number)).toBeNull()
  })

  it('will not let another account use the code', async () => {
    if (!available) return
    const asker = await signIn()
    const other = await signIn()
    const number = await guestOrder()
    const { challengeId } = await requestCode(asker, number)
    await plantKnownCode(challengeId)
    expect((await post('/v1/orders/claim/verify', other, { challengeId, code: KNOWN_CODE })).statusCode).toBe(400)
    expect(await ownerOf(number)).toBeNull()
  })

  it('requires a session', async () => {
    if (!available) return
    const res = await app.inject({ method: 'POST', url: '/v1/orders/claim/request', payload: { orderNumber: 'ES-19990101-ABCDEF' }, remoteAddress: remoteAddress() })
    expect(res.statusCode).toBe(401)
  })
})
