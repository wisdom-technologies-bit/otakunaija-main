import { describe, expect, it } from "vitest"
import { checkSubmissionLimits } from "./limits"
import { SUBMISSION_LIMITS } from "./constants"

describe("checkSubmissionLimits", () => {
  it("allows a new contributor with a free queue", () => {
    const verdict = checkSubmissionLimits(0, { waiting: 0, day: 0, week: 0 })
    expect(verdict.allowed).toBe(true)
    if (verdict.allowed) expect(verdict.remaining.waiting).toBe(SUBMISSION_LIMITS[0].waiting)
  })

  it("blocks a level 0 contributor at two waiting submissions", () => {
    const verdict = checkSubmissionLimits(0, { waiting: 2, day: 2, week: 2 })
    expect(verdict).toMatchObject({ allowed: false, reason: "waiting" })
  })

  it("blocks the daily limit before the waiting limit", () => {
    const verdict = checkSubmissionLimits(0, { waiting: 1, day: 3, week: 3 })
    expect(verdict).toMatchObject({ allowed: false, reason: "day" })
  })

  it("blocks the weekly limit", () => {
    const verdict = checkSubmissionLimits(0, { waiting: 1, day: 1, week: 10 })
    expect(verdict).toMatchObject({ allowed: false, reason: "week" })
  })

  it("gives a proven contributor a bigger queue", () => {
    expect(checkSubmissionLimits(1, { waiting: 3, day: 0, week: 0 }).allowed).toBe(true)
    expect(checkSubmissionLimits(1, { waiting: 5, day: 0, week: 0 }).allowed).toBe(false)
  })

  it("gives a trusted contributor ten slots", () => {
    expect(checkSubmissionLimits(2, { waiting: 9, day: 0, week: 0 }).allowed).toBe(true)
    expect(checkSubmissionLimits(2, { waiting: 10, day: 0, week: 0 }).allowed).toBe(false)
  })
})
