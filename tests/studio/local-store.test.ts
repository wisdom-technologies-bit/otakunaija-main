import { describe, expect, it } from "vitest"
import {
  SNAPSHOT_SCHEMA_VERSION,
  fallbackKey,
  shouldOfferRecovery,
  snapshotKey,
  type LocalSnapshot,
} from "@/lib/studio/local-store"

/**
 * Prompt 52, 2.2: what counts as recoverable work.
 *
 * The storage itself needs a browser (it is driven in Playwright), but the
 * decision to interrupt the writer with "restore these words?" is pure logic and
 * is exactly where a bug would either nag on every open or lose an afternoon.
 */

function snapshot(overrides: Partial<LocalSnapshot> = {}): LocalSnapshot {
  return { schemaVersion: SNAPSHOT_SCHEMA_VERSION, doc: { type: "doc" }, meta: {}, at: 1000, ...overrides }
}

describe("snapshot keys", () => {
  it("separates drafts, roles and people", () => {
    expect(snapshotKey("contributor", 7, 3)).toBe("contributor:3:7")
    expect(snapshotKey("admin", 7, 3)).not.toBe(snapshotKey("contributor", 7, 3))
    expect(snapshotKey("contributor", 7, 4)).not.toBe(snapshotKey("contributor", 7, 3))
  })

  it("works without an owner, for the shared admin session", () => {
    expect(snapshotKey("admin", 9, null)).toBe("admin:self:9")
  })

  it("keeps the fallback key out of the old localStorage namespace", () => {
    expect(fallbackKey("contributor:3:7")).toBe("studio:recovery:v2:contributor:3:7")
  })
})

describe("shouldOfferRecovery", () => {
  it("offers nothing when there is nothing", () => {
    expect(shouldOfferRecovery(null, null)).toBe(false)
  })

  it("offers a snapshot newer than the server copy", () => {
    expect(shouldOfferRecovery(snapshot({ at: 5000 }), 1000, 6000)).toBe(true)
  })

  it("stays quiet when the server already has the words", () => {
    expect(shouldOfferRecovery(snapshot({ at: 5000 }), 5000, 6000)).toBe(false)
    expect(shouldOfferRecovery(snapshot({ at: 4500 }), 5000, 6000)).toBe(false)
  })

  it("stays quiet for a leftover from a save that succeeded", () => {
    // Saved at 5000, snapshot written at 5500 by the same save, then the clear
    // failed. Within the grace second it is not news.
    expect(shouldOfferRecovery(snapshot({ at: 5500 }), 5000, 9000)).toBe(false)
    expect(shouldOfferRecovery(snapshot({ at: 6200 }), 5000, 9000)).toBe(true)
  })

  it("ignores a snapshot from an older shape", () => {
    expect(shouldOfferRecovery(snapshot({ schemaVersion: 0 }), null, 6000)).toBe(false)
  })

  it("ignores an empty snapshot", () => {
    expect(shouldOfferRecovery(snapshot({ doc: null }), null, 6000)).toBe(false)
  })

  it("ignores a snapshot stamped in the future by a broken clock", () => {
    expect(shouldOfferRecovery(snapshot({ at: 10_000_000 }), null, 6000)).toBe(false)
  })
})
