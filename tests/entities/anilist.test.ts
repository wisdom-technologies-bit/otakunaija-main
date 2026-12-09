import { beforeEach, describe, expect, it, vi } from "vitest"
import { searchAniList, resetAniListThrottle } from "@/lib/entities/anilist"
import { sql } from "@/lib/db"
import type { SafeFetchTransport, TransportResponse } from "@/lib/net/safe-fetch"

/**
 * Part 2.3: the AniList client must never turn a failure into "no results".
 *
 * These tests inject the wire (SafeFetchTransport), so they are deterministic
 * and make no network call at all.
 */
function response(status: number, body: unknown, headers: Record<string, string> = {}): TransportResponse {
  const text = JSON.stringify(body)
  return {
    status,
    headers: new Headers(headers),
    body: (async function* () {
      yield new TextEncoder().encode(text)
    })(),
  }
}

const PAGE = {
  data: {
    Page: {
      media: [
        {
          id: 12345,
          title: { romaji: "Fixture Show", english: "Fixture Show", native: "フィクスチャ" },
          synonyms: ["Fix"],
          coverImage: { extraLarge: "https://example.com/c.jpg" },
          startDate: { year: 2021 },
          format: "TV",
          episodes: 12,
          status: "FINISHED",
          studios: { nodes: [{ name: "Fixture Studio" }] },
          genres: ["Action"],
          description: "<b>Bold</b> text",
        },
      ],
    },
  },
}

beforeEach(async () => {
  resetAniListThrottle()
  try {
    await sql`DELETE FROM entity_anilist_cache`
  } catch {
    // Table absent in a bare environment; the client handles that too.
  }
})

describe("AniList search", () => {
  it("maps a result and never copies the description into the summary", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () => response(200, PAGE))
    const outcome = await searchAniList("anime", "fixture", { transport, skipCache: true })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.results[0].title).toBe("Fixture Show")
    expect(outcome.results[0].facts).toMatchObject({ format: "TV", episodes: 12, year: 2021 })
    expect(JSON.stringify(outcome.results[0].facts)).not.toContain("Bold")
  })

  it("says AniList is busy on a 429 rather than returning an empty list", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () =>
      response(429, { errors: [{ message: "Too Many Requests" }] }, { "retry-after": "0" }),
    )
    const outcome = await searchAniList("anime", "busy", { transport, skipCache: true })
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.busy).toBe(true)
    expect(outcome.message).toMatch(/busy/i)
  })

  it("retries once, honouring Retry-After", async () => {
    let calls = 0
    const transport = vi.fn<SafeFetchTransport>(async () => {
      calls += 1
      if (calls === 1) return response(429, {}, { "retry-after": "1" })
      return response(200, PAGE)
    })
    const outcome = await searchAniList("anime", "retry", { transport, skipCache: true })
    expect(calls).toBe(2)
    expect(outcome.ok).toBe(true)
  })

  it("reports busy when the network fails, not an empty result", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () => {
      throw new Error("boom")
    })
    const outcome = await searchAniList("anime", "boom", { transport, skipCache: true })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.busy).toBe(true)
  })

  it("caches a result for the next search", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () => response(200, PAGE))
    const first = await searchAniList("anime", "cached", { transport })
    const second = await searchAniList("anime", "cached", { transport })
    expect(first.ok && second.ok).toBe(true)
    if (second.ok) expect(second.cached).toBe(true)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it("returns an empty list only when AniList actually has no match", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () => response(200, { data: { Page: { media: [] } } }))
    const outcome = await searchAniList("anime", "nothing", { transport, skipCache: true })
    expect(outcome.ok).toBe(true)
    if (outcome.ok) expect(outcome.results).toEqual([])
  })

  it("ignores a one-character query without a request", async () => {
    const transport = vi.fn<SafeFetchTransport>(async () => response(200, PAGE))
    const outcome = await searchAniList("anime", "a", { transport })
    expect(transport).not.toHaveBeenCalled()
    expect(outcome.ok).toBe(true)
  })
})
