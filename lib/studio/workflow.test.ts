import { describe, expect, it } from "vitest"
import {
  allowedTransitions,
  assertTransition,
  isBreaking,
  isPubliclyVisible,
  labelFor,
  statusTone,
  transitionLabel,
  WORKFLOW_STATUSES,
} from "./workflow"

const NOW = new Date("2026-12-12T10:00:00Z")

describe("the workflow graph", () => {
  it("never lets a contributor approve their own work", () => {
    expect(assertTransition("submitted", "approved", "contributor").ok).toBe(false)
    expect(assertTransition("submitted", "approved", "admin").ok).toBe(true)
  })

  it("never lets a contributor publish", () => {
    for (const from of WORKFLOW_STATUSES) {
      expect(allowedTransitions(from, "contributor")).not.toContain("published")
      expect(allowedTransitions(from, "contributor")).not.toContain("scheduled")
    }
  })

  it("only the publisher (system) and an editor can publish a scheduled piece", () => {
    expect(allowedTransitions("scheduled", "system")).toEqual(["published"])
    expect(allowedTransitions("scheduled", "admin")).toContain("published")
    expect(allowedTransitions("scheduled", "contributor")).not.toContain("published")
  })

  it("cannot go straight from submitted to published", () => {
    expect(assertTransition("submitted", "published", "admin").ok).toBe(false)
  })

  it("cannot move out of rejected except back to draft", () => {
    expect(allowedTransitions("rejected", "admin")).toEqual(["draft"])
  })

  it("archiving is a one-way door for contributors", () => {
    expect(allowedTransitions("published", "contributor")).toEqual([])
    expect(allowedTransitions("archived", "admin")).toEqual(["published"])
  })

  it("refuses a no-op with a readable reason", () => {
    const check = assertTransition("draft", "draft", "admin")
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.reason).toBe("Already draft.")
  })

  it("names the move", () => {
    expect(transitionLabel("submitted", "changes_requested")).toBe("Request changes")
    expect(transitionLabel("draft", "published")).toBeNull()
  })

  it("labels and tones every status, so no screen falls through", () => {
    for (const status of WORKFLOW_STATUSES) {
      expect(labelFor(status).length).toBeGreaterThan(0)
      expect(["neutral", "progress", "good", "warn", "bad"]).toContain(statusTone(status))
    }
  })
})

describe("scheduling", () => {
  it("refuses a time in the past", () => {
    const check = assertTransition("approved", "scheduled", "admin", {
      scheduleAt: new Date("2026-12-12T09:59:00Z"),
      now: NOW,
    })
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.reason).toMatch(/already passed/i)
  })

  it("refuses a missing time", () => {
    expect(assertTransition("approved", "scheduled", "admin", { now: NOW }).ok).toBe(false)
  })

  it("refuses a schedule more than a year out", () => {
    const check = assertTransition("approved", "scheduled", "admin", {
      scheduleAt: new Date("2028-01-01T00:00:00Z"),
      now: NOW,
    })
    expect(check.ok).toBe(false)
  })

  it("accepts a real future time", () => {
    const check = assertTransition("approved", "scheduled", "admin", {
      scheduleAt: new Date("2026-12-12T18:00:00Z"),
      now: NOW,
    })
    expect(check.ok).toBe(true)
  })
})

describe("the public-leak guarantee", () => {
  it("hides a post whose publication time is in the future", () => {
    expect(isPubliclyVisible({ published_at: "2026-12-12T18:00:00Z" }, NOW)).toBe(false)
  })

  it("shows a post published a minute ago", () => {
    expect(isPubliclyVisible({ published_at: "2026-12-12T09:59:00Z" }, NOW)).toBe(true)
  })

  it("hides an archived post even though it was published", () => {
    expect(
      isPubliclyVisible({ published_at: "2026-01-01T00:00:00Z", archived_at: "2026-12-01T00:00:00Z" }, NOW),
    ).toBe(false)
  })

  it("hides a post with no publication time at all", () => {
    expect(isPubliclyVisible({ published_at: null }, NOW)).toBe(false)
  })

  it("hides a row whose timestamp is unparseable rather than guessing", () => {
    expect(isPubliclyVisible({ published_at: "not a date" }, NOW)).toBe(false)
  })
})

describe("the breaking window", () => {
  it("is open until the timestamp and closed after", () => {
    expect(isBreaking("2026-12-12T15:00:00Z", NOW)).toBe(true)
    expect(isBreaking("2026-12-12T09:00:00Z", NOW)).toBe(false)
    expect(isBreaking(null, NOW)).toBe(false)
  })
})
