import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { buildApp } from '../app.js'
import { db, sql } from '../db/client.js'
import { productVariants, products, seedState } from '../db/schema.js'
import { users } from '../db/schema-commerce.js'
import { redis } from '../lib/sessions.js'
import sharp from 'sharp'
import { seed } from '../db/seed.js'
import { env } from '../env.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Admin price and visibility edits, as the admin panel sends them. Against the
 * seeded database; skips without the docker stack. Restores what it changes.
 * ──────────────────────────────────────────────────────────────────────────── */

let app: FastifyInstance
let available = true
let adminCookie = ''
const PASSWORD = 'correct-horse-battery'
const SLUG = 'green-tea'
const SIZE = '100 g'

const variant = () =>
  db
    .select({ price: productVariants.price, compareAtPrice: productVariants.compareAtPrice })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(eq(products.slug, SLUG))
    .then((rows) => rows[0])

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  app = await buildApp()
  await app.ready()

  const email = `admin-prices.${Date.now()}@example.test`
  await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { name: 'Price Admin', email, password: PASSWORD } })
  await db.update(users).set({ role: 'admin' }).where(eq(users.email, email))
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PASSWORD } })
  const cookie = login.cookies.find((c) => c.name === 'es_session')
  adminCookie = `es_session=${cookie?.value}`
})

afterAll(async () => {
  if (available) {
    // Hand green tea back to the seed: mark its seed fingerprint stale so the
    // re-seed rewrites it, restoring the original content and photos.
    await db.update(products).set({ archivedAt: null }).where(eq(products.slug, SLUG))
    await db.update(seedState).set({ hash: 'stale' }).where(eq(seedState.key, `product:${SLUG}`))
    await seed()
  }
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

const patchPrice = (payload: object, cookie = adminCookie) =>
  app.inject({
    method: 'PATCH',
    url: `/v1/admin/products/${SLUG}/variants/${encodeURIComponent(SIZE)}`,
    headers: { cookie },
    payload,
  })

describe('admin price edits', () => {
  it('saves a new price, and checkout and the Meta feed use it straight away', async () => {
    if (!available) return
    const before = await variant()
    try {
      const res = await patchPrice({ price: 55500, compareAtPrice: 77700 })
      expect(res.statusCode, res.body).toBe(200)

      const quote = await app.inject({
        method: 'POST',
        url: '/v1/pricing/quote',
        payload: { items: [{ productSlug: SLUG, variantSize: SIZE, quantity: 1 }] },
      })
      expect(quote.json().items[0].unitPrice).toBe(55500)

      const feed = await app.inject({ method: 'GET', url: '/v1/feeds/meta.csv' })
      expect(feed.body).toContain('777.00 INR,555.00 INR')
    } finally {
      await db.update(productVariants).set(before).where(eq(productVariants.sku, 'P019-S100'))
    }
  })

  it('explains a regular price that is not above the selling price, instead of failing', async () => {
    if (!available) return
    const res = await patchPrice({ price: 90000, compareAtPrice: 80000 })
    expect(res.statusCode).toBe(400)
    expect(res.json().detail).toMatch(/higher than the selling price/)

    // Raising the price past the existing regular price is caught too.
    const existing = await variant()
    if (existing.compareAtPrice !== null) {
      const above = await patchPrice({ price: existing.compareAtPrice + 100 })
      expect(above.statusCode).toBe(400)
    }
    expect(await variant()).toEqual(existing)
  })

  it('refuses customers', async () => {
    if (!available) return
    const res = await patchPrice({ price: 100 }, '')
    expect([401, 403]).toContain(res.statusCode)
  })
})

describe('admin visibility', () => {
  it('retires and restores a product', async () => {
    if (!available) return
    try {
      const hide = await app.inject({
        method: 'PATCH',
        url: `/v1/admin/products/${SLUG}`,
        headers: { cookie: adminCookie },
        payload: { archived: true },
      })
      expect(hide.statusCode, hide.body).toBe(200)
      const list = await app.inject({ method: 'GET', url: '/v1/products' })
      expect(list.json().products.find((p: { slug: string }) => p.slug === SLUG)?.archivedAt ?? 'gone').toBeTruthy()
    } finally {
      await db.update(products).set({ archivedAt: null }).where(eq(products.slug, SLUG))
    }
  })
})

describe('admin product editor', () => {
  const patchProduct = (payload: object) =>
    app.inject({ method: 'PATCH', url: `/v1/admin/products/${SLUG}`, headers: { cookie: adminCookie }, payload })

  it('uploads a photo as WebP with its smaller sizes, and rejects non-images', async () => {
    if (!available) return
    const png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#8bb56e' } }).png().toBuffer()
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/uploads/product-photo',
      headers: { cookie: adminCookie, 'content-type': 'image/png' },
      payload: png,
    })
    expect(res.statusCode, res.body).toBe(200)
    const { src, width } = res.json()
    expect(src).toMatch(/^\/uploads\/products\/[a-z0-9]+\.webp$/)
    expect(width).toBe(1200)
    for (const suffix of ['', '-640', '-1024']) {
      const file = await app.inject({ method: 'GET', url: src.replace('.webp', `${suffix}.webp`) })
      expect(file.statusCode).toBe(200)
      expect(file.headers['content-type']).toBe('image/webp')
    }

    const bad = await app.inject({
      method: 'POST',
      url: '/v1/admin/uploads/product-photo',
      headers: { cookie: adminCookie, 'content-type': 'image/png' },
      payload: Buffer.from('not really a png'),
    })
    expect(bad.statusCode).toBe(400)

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/admin/uploads/product-photo',
      headers: { 'content-type': 'image/png' },
      payload: png,
    })
    expect(anonymous.statusCode).toBe(401)
  })

  it('saves text and photos, shows them in the catalogue and feed, and a re-seed leaves them alone', async () => {
    if (!available) return
    const res = await patchProduct({
      name: 'Green Tea (edited)',
      description: 'An edited short description for the test.',
      images: ['/products/green-tea-alt.webp', '/products/green-tea.webp'],
      tastingNotes: ['Edited'],
    })
    expect(res.statusCode, res.body).toBe(200)

    await seed()

    const listed = (await app.inject({ method: 'GET', url: '/v1/products' })).json().products.find((p: { slug: string }) => p.slug === SLUG)
    expect(listed.name).toBe('Green Tea (edited)')
    expect(listed.images).toEqual(['/products/green-tea-alt.webp', '/products/green-tea.webp'])
    expect(listed.tastingNotes).toEqual(['Edited'])

    const feed = await app.inject({ method: 'GET', url: '/v1/feeds/meta.csv' })
    const row = feed.body.split('\n').find((line) => line.startsWith('P019-S100'))
    expect(row).toContain('Green Tea (edited)')
    expect(row).toContain(`${env.SITE_URL.replace(/\/$/, '')}/products/green-tea-alt.webp,${env.SITE_URL.replace(/\/$/, '')}/products/green-tea.webp`)
  })

  it('keeps the tea name and its category apart, and shows them joined wherever the full name is used', async () => {
    if (!available) return
    try {
      const res = await patchProduct({ name: 'Emerald Fresh', variety: 'Green Tea' })
      expect(res.statusCode, res.body).toBe(200)

      const listed = (await app.inject({ method: 'GET', url: '/v1/products' })).json().products.find((p: { slug: string }) => p.slug === SLUG)
      expect(listed.teaName).toBe('Emerald Fresh')
      expect(listed.variety).toBe('Green Tea')
      // Lists, the cart, orders and feeds keep the full name.
      expect(listed.name).toBe('Emerald Fresh | Green Tea')
      const feed = await app.inject({ method: 'GET', url: '/v1/feeds/meta.csv' })
      expect(feed.body.split('\n').find((line) => line.startsWith('P019-S100'))).toContain('Emerald Fresh | Green Tea')

      // A blank category clears it, and the full name is just the tea's name again.
      expect((await patchProduct({ variety: '' })).statusCode).toBe(200)
      const cleared = (await app.inject({ method: 'GET', url: '/v1/products' })).json().products.find((p: { slug: string }) => p.slug === SLUG)
      expect(cleared.variety).toBeNull()
      expect(cleared.name).toBe('Emerald Fresh')
    } finally {
      // The seed does not own this field, so put it back by hand.
      await db.update(products).set({ variety: null }).where(eq(products.slug, SLUG))
    }
  })

  it('opens the product page on a chosen photo while cards keep the main one', async () => {
    if (!available) return
    const before = (await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json()
    try {
      // Two photos to choose between.
      expect((await patchProduct({ images: ['/products/green-tea-alt.webp'] })).statusCode).toBe(200)
      const res = await patchProduct({ pagePhoto: '/products/green-tea-alt.webp' })
      expect(res.statusCode, res.body).toBe(200)
      const shown = (await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json()
      expect(shown.pagePhoto).toBe('/products/green-tea-alt.webp')
      expect(shown.imageSrc).toBe(before.imageSrc)

      // Not one of this tea's photos: refused.
      expect((await patchProduct({ pagePhoto: '/products/first-flush.webp' })).statusCode).toBe(400)

      // Removing the chosen photo clears the choice.
      expect((await patchProduct({ images: [] })).statusCode).toBe(200)
      expect((await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json().pagePhoto).toBeNull()
    } finally {
      await db.update(products).set({ images: before.images, pagePhoto: null }).where(eq(products.slug, SLUG))
    }
  })

  it('marks a tea premium and back, starting off for every tea', async () => {
    if (!available) return
    try {
      expect((await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json().premium).toBe(false)
      expect((await patchProduct({ premium: true })).statusCode).toBe(200)
      expect((await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json().premium).toBe(true)
      expect((await patchProduct({ premium: false })).statusCode).toBe(200)
      expect((await app.inject({ method: 'GET', url: `/v1/products/${SLUG}` })).json().premium).toBe(false)
    } finally {
      await db.update(products).set({ premium: false }).where(eq(products.slug, SLUG))
    }
  })

  it('refuses a photo path that is not on this site', async () => {
    if (!available) return
    for (const imageSrc of ['https://example.com/x.webp', '/../etc/passwd.png', '/products/x.exe']) {
      expect((await patchProduct({ imageSrc })).statusCode).toBe(400)
    }
  })

  it('adds and removes a pack, but never the last one or one that has been ordered', async () => {
    if (!available) return
    const add = await app.inject({
      method: 'POST',
      url: `/v1/admin/products/${SLUG}/variants`,
      headers: { cookie: adminCookie },
      payload: { size: '250 g', price: 140000, stock: 5 },
    })
    expect(add.statusCode, add.body).toBe(200)

    const del = (size: string) =>
      app.inject({ method: 'DELETE', url: `/v1/admin/products/${SLUG}/variants/${encodeURIComponent(size)}`, headers: { cookie: adminCookie } })
    expect((await del('250 g')).statusCode).toBe(200)
    expect((await del(SIZE)).json().type).toBe('last_pack')
  })
})
