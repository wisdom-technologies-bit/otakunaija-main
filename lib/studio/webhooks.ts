/**
 * Outbound webhooks for social automation.
 *
 * Prompt 54 Part 4.5. When a site owner adds an endpoint, every publish, update
 * and archive is delivered to it as a signed POST, so a bot can post to social
 * without polling us.
 *
 * The rules that matter:
 *  - https only, through the same safe fetcher rules as the rest of the app;
 *  - the body is signed with HMAC-SHA256 over `${timestamp}.${body}` so a
 *    receiver can prove it came from us and reject a replay;
 *  - a failure is retried with backoff and then recorded, never retried forever;
 *  - nothing here throws into the publish path: a webhook is a courtesy, not a
 *    dependency.
 */
import { createHmac, timingSafeEqual } from "node:crypto"
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"

export const WEBHOOK_EVENTS = ["post.published", "post.updated", "post.archived"] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export type WebhookPayload = {
  event: WebhookEvent
  postId: number
  slug: string
  title: string
  url: string
  occurredAt: string
}

/** Backoff between attempts, in ms. Four attempts, then the delivery is dead. */
export const WEBHOOK_BACKOFF_MS = [0, 2_000, 8_000, 30_000]

/** The signature a receiver checks. Timestamp first, so a replay can be spotted. */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")
}

/** Constant-time comparison, so a wrong signature cannot be guessed byte by byte. */
export function verifyWebhook(secret: string, timestamp: number, body: string, signature: string): boolean {
  const expected = Buffer.from(signWebhook(secret, timestamp, body), "utf8")
  const given = Buffer.from(signature, "utf8")
  if (expected.length !== given.length) return false
  return timingSafeEqual(expected, given)
}

export function buildWebhookBody(payload: WebhookPayload): string {
  return JSON.stringify(payload)
}

export function isWebhookEvent(value: string): value is WebhookEvent {
  return (WEBHOOK_EVENTS as readonly string[]).includes(value)
}

type EndpointRow = { id: number; url: string; secret: string; events: string[] | null; active: boolean }

/** Endpoints that asked for this event. A null event list means "everything". */
export async function endpointsFor(event: WebhookEvent): Promise<EndpointRow[]> {
  const rows = (await sql`
    SELECT id, url, secret, events, active
      FROM webhook_endpoints
     WHERE active = true
       AND (events IS NULL OR ${event}::text = ANY(events))
     ORDER BY id ASC
     LIMIT 20
  `) as unknown as EndpointRow[]
  return rows
}

async function recordDelivery(input: {
  endpointId: number
  event: WebhookEvent
  status: "delivered" | "failed"
  attempts: number
  lastError?: string | null
}): Promise<void> {
  try {
    await sql`
      INSERT INTO webhook_deliveries (endpoint_id, event, status, attempts, last_error)
      VALUES (${input.endpointId}::int, ${input.event}::text, ${input.status}::text,
              ${input.attempts}::int, ${input.lastError ?? null}::text)
    `
  } catch (error) {
    logOnce("webhook-delivery-log", error)
  }
}

async function deliverOnce(endpoint: EndpointRow, body: string, timeoutMs: number): Promise<{ ok: boolean; error?: string }> {
  if (!endpoint.url.startsWith("https://")) return { ok: false, error: "Only https endpoints are allowed." }
  const timestamp = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-OtakuNaija-Timestamp": String(timestamp),
        "X-OtakuNaija-Signature": signWebhook(endpoint.secret, timestamp, body),
      },
      body,
      signal: controller.signal,
      redirect: "error",
    })
    if (!response.ok) return { ok: false, error: `Endpoint answered ${response.status}` }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Unknown failure" }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Send one event to every endpoint that wants it. Never throws: the caller is
 * the publish path, and a dead webhook must not become a dead publish.
 */
export async function dispatchPostEvent(
  payload: WebhookPayload,
  options: { sleep?: (ms: number) => Promise<void>; timeoutMs?: number } = {},
): Promise<{ delivered: number; failed: number }> {
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  let endpoints: EndpointRow[] = []
  try {
    endpoints = await endpointsFor(payload.event)
  } catch (error) {
    // The table may not exist yet on a deploy that has not run the SQL. That is
    // a missing feature, not a failed publish, so it is logged and skipped.
    logOnce("webhook-endpoints", error)
    return { delivered: 0, failed: 0 }
  }
  if (endpoints.length === 0) return { delivered: 0, failed: 0 }

  const body = buildWebhookBody(payload)
  let delivered = 0
  let failed = 0

  for (const endpoint of endpoints) {
    let attempts = 0
    let lastError: string | null = null
    let ok = false
    for (const delay of WEBHOOK_BACKOFF_MS) {
      if (delay > 0) await sleep(delay)
      attempts += 1
      const result = await deliverOnce(endpoint, body, options.timeoutMs ?? 5000)
      if (result.ok) {
        ok = true
        break
      }
      lastError = result.error ?? null
    }
    if (ok) delivered += 1
    else failed += 1
    await recordDelivery({
      endpointId: endpoint.id,
      event: payload.event,
      status: ok ? "delivered" : "failed",
      attempts,
      lastError,
    })
  }

  return { delivered, failed }
}
