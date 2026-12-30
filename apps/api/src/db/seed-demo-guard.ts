/*
 * The demo-order seed writes made-up orders. It must never touch a database
 * that real customers use, so it refuses unless both of these hold:
 *  - NODE_ENV is not production;
 *  - DATABASE_URL points at this machine or the local compose database.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres'])

/** Why the demo seed must not run here, or null when it may. */
export function demoSeedRefusal(env: { NODE_ENV?: string; DATABASE_URL?: string }): string | null {
  if (env.NODE_ENV === 'production') return 'NODE_ENV is production.'
  const url = env.DATABASE_URL ?? 'postgres://elegantsip:elegantsip@localhost:5432/elegantsip'
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return 'DATABASE_URL could not be read.'
  }
  if (!LOCAL_HOSTS.has(host)) return `DATABASE_URL points at "${host}", not a local database.`
  return null
}

/** Every demo order number starts with this; Insights shows a banner while any exist. */
export const DEMO_ORDER_PREFIX = 'DEMO-'
/** Demo emails use a reserved domain, so nothing is ever sent to them. */
export const DEMO_EMAIL_DOMAIN = '@demo.invalid'
/** Demo cart IDs start with this, so they can be removed without touching shoppers' carts. */
export const DEMO_CART_PREFIX = 'de300000-'
