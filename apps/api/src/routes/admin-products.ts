import { eq, sql } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { paiseSchema, problemSchema, slugSchema } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { gardenProducts, gardens, productVariants, products } from '../db/schema.js'
import { stockLedger } from '../db/schema-commerce.js'
import { ApiError } from '../lib/problem.js'
import { adminCatalogueRoutes } from './admin-catalogue.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Admin — the catalogue.
 *
 * Split from admin.ts to keep both files under the project's 300-line rule.
 * The admin auth hook lives on the parent plugin, so every route here inherits
 * it: a new route cannot accidentally ship unauthenticated.
 * ──────────────────────────────────────────────────────────────────────────── */

const originSchema = z.object({
  origin: z.string().trim().min(2).max(120),
  estate: z.string().trim().min(2).max(80),
  elevation: z.string().trim().max(60),
  harvest: z.string().trim().max(60),
  cultivar: z.string().trim().max(120),
})

const flavorSchema = z.object({
  strength: z.number().int().min(1).max(5),
  astringency: z.number().int().min(1).max(5),
  sweetness: z.number().int().min(1).max(5),
  floral: z.number().int().min(1).max(5),
  caffeine: z.number().int().min(1).max(5),
})

const brewingSchema = z.object({
  temperature: z.string().trim().max(40),
  time: z.string().trim().max(40),
  steeps: z.string().trim().max(20),
  leafAmount: z.string().trim().max(40),
  notes: z.string().trim().max(400),
})

/** A photo on this site: a root-relative path such as /products/x.webp or /uploads/products/x.webp. */
const imagePathSchema = z
  .string()
  .trim()
  .max(200)
  .regex(/^\/(?!.*\.\.)[A-Za-z0-9/_.-]+\.(webp|png|jpe?g|avif)$/i, 'Must be a photo path on this site, e.g. /uploads/products/abc.webp')

/** Derived and stable: slug + tier, matching the seed convention. */
const skuFor = (slug: string, size: string) =>
  `${slug}--${size.split(' · ')[0].toLowerCase().replace(/\s+/g, '-')}`

/** A product's category, shown with its name: "First Flush". Blank clears it. */
const varietySchema = z
  .string()
  .trim()
  .max(60)
  .nullable()
  .transform((v) => (v ? v : null))
  .describe('The product\'s category, like "First Flush"; shown as "Morning Dew | First Flush" in orders and feeds. Blank or null clears it.')

export const adminProductRoutes: FastifyPluginAsyncZod = async (app) => {
  // The staff list, retire/restore and offers; registered here so they sit inside the admin hook too.
  await app.register(adminCatalogueRoutes)

  app.post(
    '/admin/products',
    {
      config: { permission: 'products.edit' },
      schema: {
        tags: ['Admin'],
        summary: 'Add a product',
        description: [
          'Creates a product and its variants in one transaction.',
          '',
          'A tea with no price yet should be created as `coming-soon` with a zero-price,',
          'zero-stock variant. The storefront then shows a badge rather than "₹0", which',
          'would read as free, and no JSON-LD offer is emitted for it.',
        ].join('\n'),
        body: z.object({
          slug: slugSchema,
          name: z.string().trim().min(2).max(120).describe('The tea\'s own name, like "Morning Dew"'),
          variety: varietySchema.optional(),
          status: z.enum(['active', 'coming-soon']).default('active'),
          description: z.string().trim().min(10).max(600),
          longDescription: z.string().trim().max(4000).optional(),
          imageSrc: z.string().trim().min(1).max(200),
          category: z.string().trim().min(2).max(60),
          tastingNotes: z.array(z.string().trim().max(40)).max(8).default([]),
          bodyLevel: z.number().int().min(1).max(5).optional(),
          harvestLabel: z.string().trim().max(60).optional(),
          origin: originSchema.optional(),
          flavorProfile: flavorSchema.optional(),
          brewingGuide: brewingSchema.optional(),
          gardenSlug: slugSchema.optional().describe('Links the product to a garden, in both directions'),
          variants: z
            .array(
              z.object({
                size: z.string().trim().min(1).max(60).describe('e.g. "200 g"'),
                price: paiseSchema,
                stock: z.number().int().min(0).default(0),
                weightGrams: z.number().int().min(1).max(50_000).optional(),
              }),
            )
            .min(1)
            .max(10),
        }),
        response: {
          200: z.object({ slug: slugSchema, variantCount: z.number().int() }),
          404: problemSchema,
          409: problemSchema,
        },
      },
    },
    async (request) => {
      const { variants, gardenSlug, ...fields } = request.body

      const clash = await db.query.products.findFirst({ where: eq(products.slug, fields.slug) })
      if (clash) {
        throw ApiError.conflict('slug_taken', `A product with the slug "${fields.slug}" already exists.`)
      }

      const [{ max }] = await db
        .select({ max: sql<number>`COALESCE(MAX(${products.sortOrder}), -1)` })
        .from(products)

      await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(products)
          .values({
            slug: fields.slug,
            name: fields.name,
            variety: fields.variety ?? null,
            status: fields.status,
            description: fields.description,
            longDescription: fields.longDescription ?? null,
            imageSrc: fields.imageSrc,
            category: fields.category,
            tastingNotes: fields.tastingNotes,
            bodyLevel: fields.bodyLevel ?? null,
            harvestLabel: fields.harvestLabel ?? null,
            origin: fields.origin ?? null,
            flavorProfile: fields.flavorProfile ?? null,
            brewingGuide: fields.brewingGuide ?? null,
            // New teas land at the end of the catalogue order.
            sortOrder: Number(max) + 1,
          })
          .returning({ id: products.id })

        const created = await tx
          .insert(productVariants)
          .values(
            variants.map((v, i) => ({
              productId: row.id,
              size: v.size,
              sku: skuFor(fields.slug, v.size),
              price: v.price,
              stock: v.stock,
              weightGrams: v.weightGrams ?? null,
              sortOrder: i,
            })),
          )
          .returning({ id: productVariants.id, stock: productVariants.stock })

        // Opening stock is a ledger movement like any other, so the running
        // total always has an explanation behind it.
        for (const v of created) {
          if (v.stock > 0) {
            await tx.insert(stockLedger).values({ variantId: v.id, delta: v.stock, reason: 'seed' })
          }
        }

        if (gardenSlug) {
          const garden = await tx.query.gardens.findFirst({ where: eq(gardens.slug, gardenSlug) })
          if (!garden) throw ApiError.notFound(`Garden "${gardenSlug}"`)
          await tx.insert(gardenProducts).values({ gardenId: garden.id, productId: row.id })
        }
      })

      return { slug: fields.slug, variantCount: variants.length }
    },
  )

  app.patch(
    '/admin/products/:slug',
    {
      config: { permission: 'products.edit' },
      schema: {
        tags: ['Admin'],
        summary: 'Edit a product',
        description:
          'Partial update — omitted fields are left alone. Editing a product never alters a past order: order lines carry a price snapshot taken at purchase. `archived: true` retires the tea (off the shop, cannot be ordered); `false` brings it back exactly as it was.',
        params: z.object({ slug: slugSchema }),
        body: z.object({
          name: z.string().trim().min(2).max(120).optional(),
          variety: varietySchema.optional(),
          status: z.enum(['active', 'coming-soon']).optional(),
          description: z.string().trim().min(10).max(600).optional(),
          longDescription: z.string().trim().max(4000).nullable().optional(),
          imageSrc: imagePathSchema.optional(),
          images: z.array(imagePathSchema).max(12).optional().describe('Extra photos after the main one, in display order.'),
          pagePhoto: imagePathSchema.nullable().optional().describe('The photo the product page opens on (one of the product\'s photos); null opens on the main photo. Cards keep the main photo.'),
          category: z.string().trim().min(2).max(60).optional(),
          tastingNotes: z.array(z.string().trim().max(40)).max(8).optional(),
          bodyLevel: z.number().int().min(1).max(5).nullable().optional(),
          harvestLabel: z.string().trim().max(60).nullable().optional(),
          origin: originSchema.nullable().optional(),
          flavorProfile: flavorSchema.nullable().optional(),
          brewingGuide: brewingSchema.nullable().optional(),
          premium: z.boolean().optional().describe('Show a "Premium" tag beside the name on product cards'),
          sortOrder: z.number().int().min(0).optional(),
          archived: z.boolean().optional().describe('Retire (true) or bring back (false)'),
        }),
        response: { 200: z.object({ ok: z.literal(true) }), 400: problemSchema, 404: problemSchema },
      },
    },
    async (request) => {
      if (Object.keys(request.body).length === 0) {
        throw ApiError.badRequest('Send at least one field to change.')
      }
      const { archived, ...fields } = request.body
      // The product-page photo must be one of the product's photos. Picking one
      // that isn't is refused; removing the chosen photo clears the choice.
      if (fields.pagePhoto !== undefined || fields.images !== undefined || fields.imageSrc !== undefined) {
        const current = await db.query.products.findFirst({
          where: eq(products.slug, request.params.slug),
          columns: { imageSrc: true, images: true, pagePhoto: true },
        })
        if (current) {
          const photos = [fields.imageSrc ?? current.imageSrc, ...(fields.images ?? current.images ?? [])]
          if (fields.pagePhoto && !photos.includes(fields.pagePhoto)) {
            throw ApiError.badRequest('The product page photo must be one of this tea\'s photos.')
          }
          const lead = fields.pagePhoto === undefined ? current.pagePhoto : fields.pagePhoto
          if (lead && !photos.includes(lead)) fields.pagePhoto = null
        }
      }
      const rows = await db
        .update(products)
        .set({
          ...fields,
          // Retiring twice keeps the first date.
          ...(archived === undefined ? {} : { archivedAt: archived ? sql`COALESCE(${products.archivedAt}, now())` : null }),
          updatedAt: new Date(),
        })
        .where(eq(products.slug, request.params.slug))
        .returning({ id: products.id })
      if (rows.length === 0) throw ApiError.notFound(`Product "${request.params.slug}"`)
      return { ok: true as const }
    },
  )

  app.post(
    '/admin/products/:slug/variants',
    {
      config: { permission: 'products.edit' },
      schema: {
        tags: ['Admin'],
        summary: 'Add a variant',
        params: z.object({ slug: slugSchema }),
        body: z.object({
          size: z.string().trim().min(1).max(60),
          price: paiseSchema,
          stock: z.number().int().min(0).default(0),
        }),
        response: {
          200: z.object({ slug: slugSchema, size: z.string(), price: paiseSchema, stock: z.number().int() }),
          404: problemSchema,
          409: problemSchema,
        },
      },
    },
    async (request) => {
      const product = await db.query.products.findFirst({
        where: eq(products.slug, request.params.slug),
        with: { variants: true },
      })
      if (!product) throw ApiError.notFound(`Product "${request.params.slug}"`)
      if (product.variants.some((v) => v.size === request.body.size)) {
        throw ApiError.conflict('variant_exists', `"${request.body.size}" already exists on this tea.`)
      }

      const { size, price, stock } = request.body
      await db.transaction(async (tx) => {
        const [variant] = await tx
          .insert(productVariants)
          .values({
            productId: product.id,
            size,
            sku: skuFor(product.slug, size),
            price,
            stock,
            sortOrder: product.variants.length,
          })
          .returning({ id: productVariants.id })
        if (stock > 0) {
          await tx.insert(stockLedger).values({ variantId: variant.id, delta: stock, reason: 'seed' })
        }
      })

      return { slug: product.slug, size, price, stock }
    },
  )

  app.patch(
    '/admin/products/:slug/variants/:size',
    {
      config: { permission: 'products.edit' },
      schema: {
        tags: ['Admin'],
        summary: 'Change a variant price or packed weight',
        description:
          'Stock is deliberately not settable here — use `POST /admin/stock`, which records the movement in the ledger. Writing stock directly would leave an unexplained jump in the running total.',
        params: z.object({ slug: slugSchema, size: z.string().min(1).max(60) }),
        body: z
          .object({
            price: paiseSchema.optional(),
            compareAtPrice: paiseSchema
              .nullable()
              .optional()
              .describe('Regular price to show struck out during an offer. Null ends the offer; omit to leave it unchanged.'),
            weightGrams: z
              .number()
              .int()
              .min(1)
              .max(50_000)
              .nullable()
              .optional()
              .describe('Packed weight of one pack, for courier bookings. Null reads it from the size label again.'),
          })
          .refine((b) => Object.keys(b).length > 0, 'Send at least one field to change.'),
        response: {
          200: z.object({ slug: slugSchema, size: z.string(), price: paiseSchema, compareAtPrice: paiseSchema.nullable(), weightGrams: z.number().int().nullable() }),
          400: problemSchema,
          404: problemSchema,
        },
      },
    },
    async (request) => {
      const variant = await db
        .select({ id: productVariants.id, size: productVariants.size, price: productVariants.price, compareAtPrice: productVariants.compareAtPrice })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(eq(products.slug, request.params.slug))
        .then((rows) => rows.find((r) => r.size === request.params.size))

      if (!variant) {
        throw ApiError.notFound(`Variant "${request.params.size}" of "${request.params.slug}"`)
      }
      // The database refuses this too; checking first gives staff a reason instead of a 500.
      const price = request.body.price ?? variant.price
      const compareAt = request.body.compareAtPrice !== undefined ? request.body.compareAtPrice : variant.compareAtPrice
      if (compareAt !== null && compareAt <= price) {
        throw ApiError.badRequest('The struck-out price must be higher than the selling price. Clear it to end the offer.')
      }

      const [updated] = await db
        .update(productVariants)
        .set({
          price,
          ...(request.body.compareAtPrice !== undefined ? { compareAtPrice: request.body.compareAtPrice } : {}),
          ...(request.body.weightGrams !== undefined ? { weightGrams: request.body.weightGrams } : {}),
        })
        .where(eq(productVariants.id, variant.id))
        .returning({ price: productVariants.price, compareAtPrice: productVariants.compareAtPrice, weightGrams: productVariants.weightGrams })

      return { slug: request.params.slug, size: variant.size, ...updated }
    },
  )
}
