import { describe, expect, it } from "vitest"
import { describeSchedule, findScheduleConflicts, isValidTimezone, parseScheduleInput, zonedToInstant } from "@/lib/studio/schedule"

const now = new Date("2026-12-13T00:00:00Z")

describe("scheduling times", () => {
  it("turns a Lagos wall-clock time into the right instant", () => {
    const result = parseScheduleInput({ date: "2026-12-13", time: "09:30", timezone: "Africa/Lagos", now })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.at.toISOString()).toBe("2026-12-13T08:30:00.000Z")
  })

  it("handles a zone that is not on a whole hour", () => {
    expect(zonedToInstant("2026-12-13", "09:30", "Asia/Kolkata")?.toISOString()).toBe("2026-12-13T04:00:00.000Z")
  })

  it("follows the clock change rather than a fixed offset", () => {
    const summer = zonedToInstant("2026-07-01", "12:00", "Europe/London")
    const winter = zonedToInstant("2026-12-01", "12:00", "Europe/London")
    expect(summer?.toISOString()).toBe("2026-07-01T11:00:00.000Z")
    expect(winter?.toISOString()).toBe("2026-12-01T12:00:00.000Z")
  })

  it("refuses a time less than two minutes away", () => {
    const result = parseScheduleInput({ date: "2026-12-13", time: "01:00", timezone: "Africa/Lagos", now })
    expect(result).toEqual({ ok: false, reason: "too_soon" })
  })

  it("refuses an unknown zone and a malformed date", () => {
    expect(parseScheduleInput({ date: "2026-12-13", time: "09:30", timezone: "Mars/Olympus", now })).toEqual({
      ok: false,
      reason: "bad_timezone",
    })
    expect(parseScheduleInput({ date: "13/12/2026", time: "09:30", now })).toEqual({ ok: false, reason: "bad_date" })
  })

  it("knows a real zone from a made-up one", () => {
    expect(isValidTimezone("Africa/Lagos")).toBe(true)
    expect(isValidTimezone("Nowhere/Special")).toBe(false)
  })

  it("shows the local time and the UTC equivalent", () => {
    const at = new Date("2026-12-13T08:30:00Z")
    const described = describeSchedule(at, "Africa/Lagos")
    expect(described.local).toContain("09:30")
    expect(described.utc).toContain("08:30")
  })

  it("flags two items in the same minute", () => {
    const conflicts = findScheduleConflicts([
      { id: 1, title: "A", scheduledFor: "2026-12-13T08:30:00Z" },
      { id: 2, title: "B", scheduledFor: "2026-12-13T08:30:20Z" },
      { id: 3, title: "C", scheduledFor: "2026-12-13T09:30:00Z" },
    ])
    expect(conflicts.get(1)).toEqual([2])
    expect(conflicts.get(3)).toBeUndefined()
  })
})
