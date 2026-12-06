import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "./route"

const mocks = vi.hoisted(() => ({
  aggregate: vi.fn(),
  prune: vi.fn(),
}))

vi.mock("@/lib/contributors/view-events", () => ({
  aggregateDailyQualifiedViews: (...args: unknown[]) => mocks.aggregate(...args),
  pruneRawViewEvents: (...args: unknown[]) => mocks.prune(...args),
}))

function request(path = "/api/cron/contributor-views", token: string | null = "test-secret") {
  return new NextRequest(`https://otakunaija.name.ng${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
}

beforeEach(() => {
  process.env.CRON_SECRET = "test-secret"
  mocks.aggregate.mockReset().mockResolvedValue({ rows: 3 })
  mocks.prune.mockReset().mockResolvedValue({ deleted: 12 })
})

afterEach(() => {
  delete process.env.CRON_SECRET
})

describe("contributor view cron", () => {
  it("rejects a request with no bearer token", async () => {
    const response = await GET(request("/api/cron/contributor-views", null))
    expect(response.status).toBe(401)
    expect(mocks.aggregate).not.toHaveBeenCalled()
  })

  it("rejects a wrong token", async () => {
    const response = await POST(request("/api/cron/contributor-views", "nope"))
    expect(response.status).toBe(401)
  })

  it("does nothing on a dry run", async () => {
    const response = await GET(request("/api/cron/contributor-views?dry=1"))
    const body = await response.json()
    expect(body).toMatchObject({ ok: true, dry: true, retentionDays: 90 })
    expect(mocks.aggregate).not.toHaveBeenCalled()
    expect(mocks.prune).not.toHaveBeenCalled()
  })

  it("aggregates then prunes", async () => {
    const response = await GET(request())
    const body = await response.json()
    expect(body).toMatchObject({ ok: true, aggregatedDays: 3, prunedEvents: 12 })
    expect(mocks.aggregate).toHaveBeenCalledTimes(1)
    expect(mocks.prune).toHaveBeenCalledTimes(1)
  })

  it("reports a failure without leaking internals", async () => {
    mocks.aggregate.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:5432"))
    const response = await POST(request())
    const body = await response.json()
    expect(response.status).toBe(500)
    expect(body).toEqual({ ok: false, error: "Aggregation failed" })
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED")
  })
})
