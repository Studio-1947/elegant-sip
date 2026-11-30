import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { createHmac } from 'node:crypto'

const { SECRET, AANGAN_URL } = vi.hoisted(() => {
  // env.ts validates at import time, so this must run before any app import.
  const secret = 'test-interakt-webhook-secret'
  const aangan = 'https://aangan.test/api/webhooks/interakt'
  process.env.INTERAKT_WEBHOOK_SECRET = secret
  process.env.AANGAN_INTERAKT_WEBHOOK_URL = aangan
  return { SECRET: secret, AANGAN_URL: aangan }
})

import { buildApp } from '../app.js'
import { sql } from '../db/client.js'
import { redis } from '../lib/sessions.js'

/*
 * One Interakt account serves Elegant Sip and Aangan, and Interakt allows one webhook URL, so every
 * event lands here. Anything Aangan tagged (`aangan:` callback data: login codes, and the host's
 * Accept / Decline taps on a booking request) is passed on to Aangan byte for byte, with the
 * original signature, which Aangan verifies itself.
 */

let app: FastifyInstance
let available = true
let forwarded: { body: string; signature: string | null }[] = []
let aanganStatus = 200

const realFetch = globalThis.fetch
const fetchStub = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url === AANGAN_URL) {
    const headers = new Headers(init?.headers)
    forwarded.push({ body: String(init?.body), signature: headers.get('interakt-signature') })
    return new Response('{}', { status: aanganStatus })
  }
  return realFetch(input, init)
})

beforeAll(async () => {
  try {
    await sql`SELECT 1`
  } catch {
    available = false
    return
  }
  vi.stubGlobal('fetch', fetchStub)
  app = await buildApp()
  await app.ready()
})

afterAll(async () => {
  vi.unstubAllGlobals()
  if (app) await app.close()
  await sql.end({ timeout: 5 }).catch(() => {})
  await redis.quit().catch(() => {})
})

beforeEach(() => {
  forwarded = []
  aanganStatus = 200
})

const sign = (raw: string) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`

async function deliver(payload: unknown) {
  const raw = JSON.stringify(payload)
  const signature = sign(raw)
  const res = await app.inject({
    method: 'POST',
    url: '/v1/webhooks/interakt',
    headers: { 'content-type': 'application/json', 'interakt-signature': signature },
    payload: raw,
  })
  return { res, raw, signature }
}

const stamp = () => `${Date.now()}-${Math.random()}`

describe('shared Interakt webhook: passing Aangan events on', () => {
  it('forwards a host tapping Accept on an Aangan booking request, unchanged', async () => {
    if (!available) return
    const { res, raw, signature } = await deliver({
      type: 'message_api_clicked',
      timestamp: stamp(),
      data: { message: { id: `m-${stamp()}`, callback_data: 'aangan:req:3f1c2a9e-1d2b-4c5d-8e9f-0a1b2c3d4e5f', button_text: 'Accept' } },
    })
    expect(res.statusCode).toBe(200)
    expect(forwarded).toEqual([{ body: raw, signature }])
  })

  it('forwards a quick-reply tap shaped as Interakt documents it (reference inside meta_data.source_data)', async () => {
    if (!available) return
    const { res, raw, signature } = await deliver({
      version: '1.0',
      type: 'message_api_clicked',
      timestamp: stamp(),
      data: {
        customer: { channel_phone_number: '919800000000' },
        message: {
          id: `m-${stamp()}`,
          message_content_type: 'Template',
          click_type: 'QR',
          button_text: 'Decline',
          button_payload: { payload: { type: 'QUICK_REPLY', text: 'Decline' } },
          meta_data: { source: 'PublicInterakt', source_data: { callback_data: 'aangan:req:3f1c2a9e-1d2b-4c5d-8e9f-0a1b2c3d4e5f' } },
        },
      },
    })
    expect(res.statusCode).toBe(200)
    expect(forwarded).toEqual([{ body: raw, signature }])
  })

  it('still forwards Aangan login-code delivery statuses', async () => {
    if (!available) return
    const { res } = await deliver({
      type: 'message_api_delivered',
      timestamp: stamp(),
      data: { message: { id: `m-${stamp()}`, callbackData: 'aangan:otp:challenge-1' } },
    })
    expect(res.statusCode).toBe(200)
    expect(forwarded).toHaveLength(1)
  })

  it('keeps Elegant Sip events to itself', async () => {
    if (!available) return
    const { res } = await deliver({
      type: 'message_api_clicked',
      timestamp: stamp(),
      data: { message: { id: `m-${stamp()}`, callback_data: 'elegant:order:1' } },
    })
    expect(res.statusCode).toBe(200)
    expect(forwarded).toHaveLength(0)
  })

  it('asks Interakt to retry when Aangan cannot take the event', async () => {
    if (!available) return
    aanganStatus = 503
    const { res } = await deliver({
      type: 'message_api_clicked',
      timestamp: stamp(),
      data: { message: { id: `m-${stamp()}`, callback_data: 'aangan:req:3f1c2a9e-1d2b-4c5d-8e9f-0a1b2c3d4e5f' } },
    })
    expect(res.statusCode).toBe(502)
  })
})
