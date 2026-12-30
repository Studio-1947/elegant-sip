import '../dev-defaults.js'
import { DEMO_CART_PREFIX, DEMO_EMAIL_DOMAIN, DEMO_ORDER_PREFIX, demoSeedRefusal } from './seed-demo-guard.js'

/* ────────────────────────────────────────────────────────────────────────────
 * DEMO ORDERS FOR LOCAL DEVELOPMENT ONLY.
 *
 *   npm run db:seed:demo                 add about 400 made-up orders
 *   npm run db:seed:demo -- --remove     take them all out again
 *
 * Fills Insights with something to look at on a laptop. Refuses to run in
 * production or against any database that is not on this machine.
 *
 * Every order number starts with DEMO-, every email ends in @demo.invalid
 * (never sent to), and Insights shows a "Demo orders are included" banner while
 * any exist. Stock, invoices and the stock ledger are left alone. Running it
 * again replaces the previous demo data with the same orders (it is seeded, so
 * the numbers repeat).
 * ──────────────────────────────────────────────────────────────────────────── */

const refusal = demoSeedRefusal(process.env)
if (refusal) {
  console.error(`[demo seed] Refusing to run: ${refusal} This seed writes made-up orders and is for local development only.`)
  process.exit(1)
}

// Loaded only after the guard, so a refused run never even connects.
const { inArray, like, sql: raw } = await import('drizzle-orm')
const { db, sql } = await import('./client.js')
const { products } = await import('./schema.js')
const { carts, orderItems, orders, payments, refunds } = await import('./schema-commerce.js')

async function removeDemo() {
  const ids = (await db.select({ id: orders.id }).from(orders).where(like(orders.number, `${DEMO_ORDER_PREFIX}%`))).map((r) => r.id)
  await db.delete(carts).where(raw`${carts.id}::text like ${`${DEMO_CART_PREFIX}%`}`)
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    await db.delete(refunds).where(inArray(refunds.orderId, chunk))
    await db.delete(orders).where(inArray(orders.id, chunk))
  }
  return ids.length
}

/* A small seeded generator, so every run builds the same shop. */
let seed = 20261230
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]
const weighted = <T>(entries: readonly [T, number][]) => {
  const total = entries.reduce((a, [, w]) => a + w, 0)
  let r = rand() * total
  for (const [value, w] of entries) if ((r -= w) <= 0) return value
  return entries[entries.length - 1][0]
}

// [state as a shopper might type it, city, pincode]. A few use the old or short names on purpose.
const PLACES: [string, string, string, number][] = [
  ['West Bengal', 'Kolkata', '700019', 14],
  ['West Bengal', 'Siliguri', '734001', 5],
  ['west bengal', 'Darjeeling', '734101', 3],
  ['Maharashtra', 'Mumbai', '400050', 12],
  ['Maharashtra', 'Pune', '411001', 6],
  ['Karnataka', 'Bengaluru', '560034', 12],
  ['Delhi', 'New Delhi', '110017', 8],
  ['New Delhi', 'New Delhi', '110003', 3],
  ['Tamil Nadu', 'Chennai', '600017', 6],
  ['Telangana', 'Hyderabad', '500034', 6],
  ['Gujarat', 'Ahmedabad', '380009', 4],
  ['Kerala', 'Kochi', '682016', 3],
  ['Orissa', 'Bhubaneswar', '751001', 2],
  ['Assam', 'Guwahati', '781005', 3],
  ['Sikkim', 'Gangtok', '737101', 2],
  ['Rajasthan', 'Jaipur', '302001', 3],
  ['Uttar Pradesh', 'Lucknow', '226001', 3],
  ['Haryana', 'Gurugram', '122002', 4],
  ['Punjab', 'Chandigarh', '160017', 2],
  ['Goa', 'Panaji', '403001', 1],
]
const ATTRIBUTION: [object | null, number][] = [
  [null, 34],
  [{ source: 'instagram', medium: 'social', campaign: 'first-flush-launch' }, 14],
  [{ source: 'instagram', medium: 'social', campaign: 'winter-blends' }, 6],
  [{ click: 'meta' }, 12],
  [{ click: 'google' }, 10],
  [{ source: 'newsletter', medium: 'email', campaign: 'monthly-letter' }, 8],
  [{ referrer: 'www.google.com' }, 9],
  [{ referrer: 'www.youtube.com' }, 3],
  [{ source: 'whatsapp', medium: 'chat' }, 4],
]
const FIRST = ['Aarav', 'Ananya', 'Ishaan', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Saanvi', 'Vikram', 'Priya', 'Arjun', 'Kavya', 'Nikhil', 'Tara', 'Dev', 'Zoya']
const LAST = ['Sharma', 'Banerjee', 'Iyer', 'Reddy', 'Mehta', 'Das', 'Nair', 'Gupta', 'Bose', 'Khan', 'Singh', 'Rao', 'Pillai', 'Chatterjee']

const DAY = 24 * 60 * 60 * 1000

async function addDemo() {
  const catalogue = await db.query.products.findMany({
    where: raw`${products.archivedAt} is null and ${products.status} = 'active'`,
    with: { variants: true },
  })
  const packs = catalogue.flatMap((p) => p.variants.filter((v) => v.price > 0).map((v) => ({ p, v })))
  if (packs.length === 0) throw new Error('No teas with prices in this database. Run the normal seed first.')

  // 160 customers; about a third come back.
  const people = Array.from({ length: 160 }, (_, i) => {
    const first = pick(FIRST)
    const last = pick(LAST)
    const place = weighted(PLACES.map((x) => [x, x[3]] as [typeof x, number]))
    return { name: `${first} ${last}`, email: `${first}.${last}.${i}${DEMO_EMAIL_DOMAIN}`.toLowerCase(), place, loyal: rand() < 0.35 }
  })

  const now = Date.now()
  const orderRows: (typeof orders.$inferInsert)[] = []
  const lines: { number: string; items: (typeof orderItems.$inferInsert)[] }[] = []
  for (let i = 0; i < 400; i++) {
    const who = rand() < 0.45 ? pick(people.filter((p) => p.loyal)) : pick(people)
    // Busier recently: skew the spread towards today. A few land in the last minutes before or after India midnight.
    const ageDays = Math.floor(Math.pow(rand(), 1.6) * 395)
    let paid = new Date(now - ageDays * DAY - Math.floor(rand() * DAY))
    if (i % 40 === 0) {
      const istMidnight = Date.UTC(paid.getUTCFullYear(), paid.getUTCMonth(), paid.getUTCDate()) - 5.5 * 60 * 60 * 1000
      paid = new Date(istMidnight + (rand() < 0.5 ? -60_000 : 60_000))
    }
    if (paid.getTime() > now) paid = new Date(now - 60 * 60 * 1000)
    const count = weighted<number>([[1, 55], [2, 30], [3, 12], [4, 3]])
    const items = Array.from({ length: count }, () => {
      const { p, v } = pick(packs)
      const quantity = weighted<number>([[1, 70], [2, 22], [3, 8]])
      return { productSlug: p.slug, productName: p.fullName, variantSize: v.size, sku: v.sku, imageSrc: p.imageSrc, unitPrice: v.price, quantity, lineTotal: v.price * quantity }
    })
    const subtotal = items.reduce((a, l) => a + l.lineTotal, 0)
    const discount = rand() < 0.12 ? Math.round(subtotal * 0.1) : 0
    const shippingFee = subtotal - discount >= 99900 ? 0 : 7900
    const total = subtotal - discount + shippingFee
    const ageHours = (now - paid.getTime()) / 3_600_000
    const status = weighted<'paid' | 'packed' | 'shipped' | 'delivered' | 'cancelled'>(
      ageHours < 36 ? [['paid', 6], ['packed', 3], ['cancelled', 1]] : ageHours < 24 * 7 ? [['shipped', 5], ['delivered', 4], ['paid', 1], ['cancelled', 1]] : [['delivered', 92], ['cancelled', 6], ['shipped', 2]],
    )
    const number = `${DEMO_ORDER_PREFIX}${paid.toISOString().slice(0, 10).replace(/-/g, '')}-${String(i).padStart(4, '0')}`
    const [state, city, pin] = who.place
    orderRows.push({
      number,
      email: rand() < 0.08 ? who.email.toUpperCase() : who.email,
      status,
      shippingName: who.name,
      shippingLine1: `${10 + i} Demo Road`,
      shippingCity: city,
      shippingPostalCode: pin,
      shippingState: state,
      shippingPhone: `9${String(800000000 + i).padStart(9, '0')}`,
      subtotal,
      discount,
      couponCode: discount ? 'DEMO10' : null,
      shippingMethod: 'standard',
      shippingFee,
      tax: Math.round(total - total / 1.05),
      total,
      attribution: weighted(ATTRIBUTION) as never,
      placedAt: new Date(paid.getTime() - 4 * 60 * 1000),
      paidAt: paid,
      shippedAt: status === 'shipped' || status === 'delivered' ? new Date(paid.getTime() + 2 * DAY) : null,
      cancelledAt: status === 'cancelled' ? new Date(paid.getTime() + 6 * 60 * 60 * 1000) : null,
    })
    lines.push({ number, items: items.map((l) => ({ ...l, orderId: '' })) })
  }

  const inserted = await db.insert(orders).values(orderRows).returning({ id: orders.id, number: orders.number, total: orders.total, status: orders.status, paidAt: orders.paidAt })
  const idOf = new Map(inserted.map((o) => [o.number, o]))
  const itemRows = lines.flatMap(({ number, items }) => items.map((l) => ({ ...l, orderId: idOf.get(number)!.id })))
  for (let i = 0; i < itemRows.length; i += 500) await db.insert(orderItems).values(itemRows.slice(i, i + 500))

  // Payments for every order; most cancellations refunded in full, a few partial refunds on delivered orders.
  const pays = await db
    .insert(payments)
    .values(inserted.map((o) => ({ orderId: o.id, providerOrderId: `demo_${o.number}`, providerPaymentId: `demo_pay_${o.number}`, status: 'captured' as const, amount: o.total, method: pick(['upi', 'card', 'netbanking']), capturedAt: o.paidAt })))
    .returning({ id: payments.id, orderId: payments.orderId })
  const payOf = new Map(pays.map((p) => [p.orderId, p.id]))
  const refundRows = inserted.flatMap((o) => {
    const full = o.status === 'cancelled' && rand() < 0.8
    const partial = o.status === 'delivered' && rand() < 0.03
    if (!full && !partial) return []
    const amount = full ? o.total : Math.round(o.total * 0.4)
    return [{ orderId: o.id, paymentId: payOf.get(o.id)!, idempotencyKey: `demo-${o.number}`, amount, status: 'processed' as const, reason: full ? 'Cancelled before dispatch (demo)' : 'Damaged in transit (demo)', processedAt: new Date(o.paidAt!.getTime() + 2 * DAY) }]
  })
  if (refundRows.length) await db.insert(refunds).values(refundRows)

  // Carts from the last 85 days: some left, some reached checkout, some became the recent orders above.
  const recent = inserted.filter((o) => o.paidAt && now - o.paidAt.getTime() < 85 * DAY)
  const cartRows = Array.from({ length: 140 }, (_, i) => {
    const items = Array.from({ length: weighted<number>([[1, 60], [2, 30], [3, 10]]) }, () => {
      const { p, v } = pick(packs)
      return { productSlug: p.slug, productName: p.fullName, variantSize: v.size, quantity: 1, unitPrice: v.price }
    })
    const converted = i < recent.length && rand() < 0.45 ? recent[i] : null
    const created = converted ? new Date(converted.paidAt!.getTime() - 30 * 60 * 1000) : new Date(now - Math.floor(rand() * 85 * DAY))
    return {
      id: `${DEMO_CART_PREFIX}0000-4000-8000-${String(i).padStart(12, '0')}`,
      items,
      itemCount: items.reduce((a, l) => a + l.quantity, 0),
      subtotal: items.reduce((a, l) => a + l.unitPrice * l.quantity, 0),
      checkoutStartedAt: converted || rand() < 0.4 ? new Date(created.getTime() + 10 * 60 * 1000) : null,
      orderId: converted?.id ?? null,
      createdAt: created,
      updatedAt: new Date(created.getTime() + 15 * 60 * 1000),
    }
  })
  await db.insert(carts).values(cartRows)
  return { orders: inserted.length, refunds: refundRows.length, carts: cartRows.length }
}

try {
  const removed = await removeDemo()
  if (process.argv.includes('--remove')) {
    console.info(`[demo seed] Removed ${removed} demo orders and their carts.`)
  } else {
    const added = await addDemo()
    console.info(`[demo seed] Added ${added.orders} demo orders, ${added.refunds} refunds and ${added.carts} carts${removed ? ` (replacing ${removed})` : ''}. Remove them with: npm run db:seed:demo -- --remove`)
  }
} finally {
  await sql.end({ timeout: 5 })
}
