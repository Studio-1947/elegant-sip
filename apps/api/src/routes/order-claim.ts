import { randomInt, randomUUID } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import { and, eq, isNull } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { problemSchema } from '@elegantsip/shared'
import { db } from '../db/client.js'
import { orders } from '../db/schema-commerce.js'
import { sendEmail } from '../lib/email.js'
import { ApiError } from '../lib/problem.js'
import { redis } from '../lib/sessions.js'
import { ARGON2, isPlaceholderEmail, limit } from './auth-shared.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Adding a guest order to the signed-in account, by proving access to the
 * email it was placed with: the order number asks for a code, the code is sent
 * to the order's address only, and the order moves when the code comes back.
 *
 * This covers what automatic claiming cannot: WhatsApp-only accounts (no real
 * address to match) and orders placed with a different address. Nobody can
 * pull a stranger's order in without that stranger's inbox.
 *
 * The request answers the same whether or not the order exists or is a guest
 * order, so it cannot be used to test order numbers. Challenges live in Redis,
 * as two-step sign-in challenges do: short-lived, no table needed.
 * ──────────────────────────────────────────────────────────────────────────── */

export const CLAIM_CODE_TTL_SECONDS = 10 * 60
const MAX_ATTEMPTS_PER_CODE = 5
/** Codes one account may ask for in an hour: stops walking through order numbers. */
const MAX_REQUESTS_PER_USER_HOUR = 5
/** Codes one order's inbox may receive in an hour. */
const MAX_CODES_PER_ORDER_HOUR = 3

export const claimKey = (challengeId: string) => `order-claim:${challengeId}`
const attemptsKey = (challengeId: string) => `order-claim:${challengeId}:guesses`

const codeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.')
const invalidCode = () => ApiError.badRequest('That code is invalid or has expired. Request a new one.')
const tooMany = () =>
  new ApiError(429, 'order_claim_rate_limited', 'Too many requests', 'Too many codes requested. Please try again in an hour.')

const requireSession = (session: { userId: string } | null) => {
  if (!session) throw new ApiError(401, 'unauthenticated', 'Sign in required', 'Sign in to add an order to your account.')
  return session
}

/** Counts one use of an hourly budget; true while it is within `max`. */
async function withinHourly(key: string, max: number): Promise<boolean> {
  const count = await redis.incr(key)
  if (count === 1) await redis.expire(key, 60 * 60)
  return count <= max
}

export const orderClaimRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/orders/claim/request',
    {
      config: limit(10, '10 minutes'),
      schema: {
        tags: ['Orders'],
        summary: 'Email a code to add a guest order to this account',
        description:
          'Sends a 6-digit code to the email address the order was placed with. Answers alike whether or not the order exists, so order numbers cannot be tested. `alreadyYours` is true when the order is in this account already. `delivered` is false when there is no order to send for, or the email could not be sent.',
        body: z.object({ orderNumber: z.string().trim().min(4).max(40) }),
        response: {
          200: z.object({ challengeId: z.string().uuid(), delivered: z.boolean(), alreadyYours: z.boolean() }),
          401: problemSchema,
          429: problemSchema,
        },
      },
    },
    async (request) => {
      const session = requireSession(request.session)
      if (!(await withinHourly(`order-claim:user:${session.userId}`, MAX_REQUESTS_PER_USER_HOUR))) throw tooMany()

      const challengeId = randomUUID()
      const number = request.body.orderNumber.toUpperCase()
      const order = await db.query.orders.findFirst({
        where: eq(orders.number, number),
        columns: { id: true, number: true, email: true, userId: true },
      })
      if (order?.userId === session.userId) return { challengeId, delivered: false, alreadyYours: true }
      // Not found, another account's, or no real address: the same answer, and nothing sent.
      if (!order || order.userId !== null || isPlaceholderEmail(order.email)) {
        return { challengeId, delivered: false, alreadyYours: false }
      }
      if (!(await withinHourly(`order-claim:order:${order.id}`, MAX_CODES_PER_ORDER_HOUR))) throw tooMany()

      const code = String(randomInt(100000, 1_000_000))
      await redis.set(
        claimKey(challengeId),
        JSON.stringify({ orderId: order.id, userId: session.userId, codeHash: await hash(code, ARGON2) }),
        'EX',
        CLAIM_CODE_TTL_SECONDS,
      )
      // No retry: a code that arrives after it expires helps nobody.
      const { delivered } = await sendEmail(
        {
          to: order.email,
          kind: 'order_claim_code',
          subject: `Your code to add order ${order.number} to your account`,
          heading: 'Add this order to your account',
          body: [
            `Someone signed in to Elegant Sip asked to add order ${order.number} to their account. If that was you, enter this code on the My Account page:`,
            code,
            'The code expires in 10 minutes. If this was not you, ignore this email: the order stays as it is.',
          ],
        },
        { retry: false },
      )
      return { challengeId, delivered, alreadyYours: false }
    },
  )

  app.post(
    '/orders/claim/verify',
    {
      config: limit(10, '10 minutes'),
      schema: {
        tags: ['Orders'],
        summary: 'Add a guest order to this account with the emailed code',
        body: z.object({ challengeId: z.string().uuid(), code: codeSchema }),
        response: { 200: z.object({ orderNumber: z.string() }), 400: problemSchema, 401: problemSchema, 409: problemSchema },
      },
    },
    async (request) => {
      const session = requireSession(request.session)
      const key = claimKey(request.body.challengeId)
      const raw = await redis.get(key)
      if (!raw) throw invalidCode()
      const challenge = JSON.parse(raw) as { orderId: string; userId: string; codeHash: string }
      // Bound to the account that asked: a code read over someone's shoulder is no use elsewhere.
      if (challenge.userId !== session.userId) throw invalidCode()

      // Spend a guess before checking, atomically, so parallel guesses cannot outrun the cap.
      const guesses = await redis.incr(attemptsKey(request.body.challengeId))
      if (guesses === 1) await redis.expire(attemptsKey(request.body.challengeId), CLAIM_CODE_TTL_SECONDS)
      if (guesses > MAX_ATTEMPTS_PER_CODE) {
        await redis.del(key)
        throw invalidCode()
      }
      if (!(await verify(challenge.codeHash, request.body.code))) throw invalidCode()
      // DEL returns 0 when a parallel request already used the code.
      if ((await redis.del(key)) === 0) throw invalidCode()

      const [claimed] = await db
        .update(orders)
        .set({ userId: session.userId })
        .where(and(eq(orders.id, challenge.orderId), isNull(orders.userId)))
        .returning({ number: orders.number })
      if (!claimed) throw ApiError.conflict('order_already_linked', 'That order has already been added to an account.')
      request.log.info({ orderNumber: claimed.number }, 'guest order added to account by emailed code')
      return { orderNumber: claimed.number }
    },
  )
}
