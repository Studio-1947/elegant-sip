import { createHash, randomBytes } from 'node:crypto'
import Redis from 'ioredis'
import type { UserRole } from '@elegantsip/shared'
import { env } from '../env.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Sessions.
 *
 * Opaque random token in an httpOnly cookie, with the session record in Redis.
 * Deliberately not a JWT in localStorage: a JWT there is readable by any XSS
 * and cannot be revoked, whereas a session can be destroyed server-side the
 * moment something looks wrong.
 *
 * Only a SHA-256 hash of the token is used as the Redis key, so a dump of
 * Redis does not hand anyone a set of usable session cookies.
 * ──────────────────────────────────────────────────────────────────────────── */

export const SESSION_COOKIE = 'es_session'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 days

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  lazyConnect: false,
  // Never let a Redis blip take the process down; routes handle failures.
  enableOfflineQueue: true,
})

redis.on('error', (err) => {
  // Logged rather than thrown: ioredis reconnects on its own.
  console.error('[redis]', err.message)
})

/**
 * For the readiness probe. Bounded, because with the offline queue on a ping
 * to a dead server waits out every reconnect attempt instead of failing.
 */
export async function pingRedis(timeoutMs = 1_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  try {
    return await Promise.race([redis.ping().then((reply) => reply === 'PONG'), timeout])
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export interface SessionData {
  userId: string
  email: string
  /** The role at sign-in. A hint only: access checks read the database (lib/staff.ts). */
  role: UserRole
  /** Epoch ms of the last staff (/admin) request; see touchStaffSession. */
  staffSeenAt?: number
}

/** A staff session left unused in the admin this long is ended, whatever its 30-day expiry. */
export const STAFF_IDLE_SECONDS = 60 * 60 * 12
/** How stale the stamp may get before it is written again, so a busy page is not a Redis write per request. */
const STAFF_SEEN_WRITE_EVERY_MS = 60_000

const keyFor = (token: string) => `session:${createHash('sha256').update(token).digest('hex')}`

export async function createSession(data: SessionData): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await redis.set(keyFor(token), JSON.stringify(data), 'EX', SESSION_TTL_SECONDS)
  return token
}

export async function readSession(token: string | undefined): Promise<SessionData | null> {
  if (!token) return null
  const raw = await redis.get(keyFor(token))
  if (!raw) return null
  try {
    return JSON.parse(raw) as SessionData
  } catch {
    return null
  }
}

/**
 * Called on every staff request. Ends a session idle in the admin for longer
 * than STAFF_IDLE_SECONDS and returns false; otherwise stamps it and returns
 * true. A session with no stamp yet (one from sign-in, or from before this
 * rule) starts its clock now.
 */
export async function touchStaffSession(token: string | undefined, data: SessionData, now = Date.now()): Promise<boolean> {
  if (!token) return false
  if (data.staffSeenAt !== undefined && now - data.staffSeenAt > STAFF_IDLE_SECONDS * 1000) {
    await destroySession(token)
    return false
  }
  if (data.staffSeenAt === undefined || now - data.staffSeenAt > STAFF_SEEN_WRITE_EVERY_MS) {
    // KEEPTTL: the stamp never extends the session's own expiry. XX: a session ended meanwhile stays ended.
    await redis.set(keyFor(token), JSON.stringify({ ...data, staffSeenAt: now }), 'KEEPTTL', 'XX')
  }
  return true
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return
  await redis.del(keyFor(token))
}

/** Invalidate every session for a user — used on password change. */
export async function destroyAllSessionsFor(userId: string): Promise<void> {
  const stream = redis.scanStream({ match: 'session:*', count: 200 })
  for await (const keys of stream as AsyncIterable<string[]>) {
    if (keys.length === 0) continue
    const values = await redis.mget(...keys)
    const doomed = keys.filter((_, i) => {
      try {
        return values[i] && (JSON.parse(values[i]!) as SessionData).userId === userId
      } catch {
        return false
      }
    })
    if (doomed.length > 0) await redis.del(...doomed)
  }
}

/*
 * Hosting platforms that hand every project its own subdomain. Two projects
 * under one of these share their last two labels but are *different sites* to
 * the browser, so the registrable domain needs one label more than usual.
 * A full public-suffix list is overkill; these are the hosts in play.
 */
const PROJECT_SUBDOMAIN_SUFFIXES = [
  'up.railway.app',
  'vercel.app',
  'onrender.com',
  'netlify.app',
  'fly.dev',
  'pages.dev',
  'workers.dev',
  'herokuapp.com',
  'github.io',
]

/** The part of a hostname that decides same-site, e.g. `a.b.example.com` → `example.com`. */
function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '').split(':')[0] ?? ''
  for (const suffix of PROJECT_SUBDOMAIN_SUFFIXES) {
    if (host === suffix) return host
    if (host.endsWith(`.${suffix}`)) {
      const project = host.slice(0, -(suffix.length + 1)).split('.').pop() ?? ''
      return `${project}.${suffix}`
    }
  }
  return host.split('.').slice(-2).join('.')
}

const site = (() => {
  try {
    const url = new URL(env.SITE_URL)
    return { domain: registrableDomain(url.hostname), https: url.protocol === 'https:' }
  } catch {
    return { domain: null, https: true }
  }
})()

/*
 * Cookie policy, derived per request rather than fixed.
 *
 * When the storefront and the API share a site (elegantsip.in and
 * api.elegantsip.in) `Lax` is right: it is sent on the payment gateway's
 * redirect back to the site, where `Strict` would drop the cookie and log the
 * customer out at the worst possible moment.
 *
 * When they are on different sites — a Vercel storefront calling a Railway API
 * — `Lax` is not merely stricter, it is *broken*: the browser withholds the
 * cookie from every cross-site fetch, so the customer signs in successfully and
 * is anonymous again on the next request. That case needs `None`, which the
 * spec only honours alongside `Secure`. CSRF is held off instead by the CORS
 * allowlist plus the preflight that every JSON request here triggers.
 */
export function sessionCookieOptions(hostname: string) {
  const crossSite = site.domain !== null && registrableDomain(hostname) !== site.domain
  return {
    httpOnly: true,
    sameSite: crossSite ? ('none' as const) : ('lax' as const),
    /*
     * Follows the storefront's own scheme rather than NODE_ENV. `Secure` over
     * plain HTTP is not merely redundant — the browser discards the cookie
     * outright, so a production server not yet behind HTTPS (a VPS reached by
     * IP while a domain is still being arranged) could never sign anyone in.
     * Serving that same site over HTTPS turns the flag back on by itself.
     * Cross-site always forces it, since `SameSite=None` requires it.
     */
    secure: site.https || crossSite,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  }
}
