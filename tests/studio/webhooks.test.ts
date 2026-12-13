import { describe, expect, it } from "vitest"
import {
  WEBHOOK_BACKOFF_MS,
  buildWebhookBody,
  isWebhookEvent,
  signWebhook,
  verifyWebhook,
} from "@/lib/studio/webhooks"

const payload = {
  event: "post.published" as const,
  postId: 12,
  slug: "one-piece-final-saga",
  title: "One Piece final saga",
  url: "https://otakunaija.name.ng/blog/one-piece-final-saga",
  occurredAt: "2026-12-13T00:00:00.000Z",
}

describe("outbound webhooks", () => {
  it("signs the timestamp and the body together", () => {
    const signature = signWebhook("s3cret", 1700000000000, buildWebhookBody(payload))
    expect(signature).toHaveLength(64)
    expect(verifyWebhook("s3cret", 1700000000000, buildWebhookBody(payload), signature)).toBe(true)
  })

  it("rejects a body that changed after signing", () => {
    const body = buildWebhookBody(payload)
    const signature = signWebhook("s3cret", 1700000000000, body)
    expect(verifyWebhook("s3cret", 1700000000000, `${body} `, signature)).toBe(false)
  })

  it("rejects the wrong secret and a moved timestamp", () => {
    const body = buildWebhookBody(payload)
    const signature = signWebhook("s3cret", 1700000000000, body)
    expect(verifyWebhook("other", 1700000000000, body, signature)).toBe(false)
    expect(verifyWebhook("s3cret", 1700000000001, body, signature)).toBe(false)
  })

  it("survives a signature of the wrong length", () => {
    expect(verifyWebhook("s3cret", 1, "{}", "short")).toBe(false)
  })

  it("knows its own event names", () => {
    expect(isWebhookEvent("post.published")).toBe(true)
    expect(isWebhookEvent("post.deleted")).toBe(false)
  })

  it("retries a few times and then stops", () => {
    expect(WEBHOOK_BACKOFF_MS.length).toBe(4)
    expect(WEBHOOK_BACKOFF_MS[0]).toBe(0)
  })
})
