/**
 * Submission limits by trust level. Pure, so the numbers are testable and the
 * dashboard can explain them without a query.
 */

import { SUBMISSION_LIMITS, type TrustLevel } from "./constants"
import type { SubmissionCounts } from "./repo"

export type LimitVerdict =
  | { allowed: true; remaining: { waiting: number; day: number; week: number } }
  | { allowed: false; reason: "waiting" | "day" | "week"; message: string }

export function checkSubmissionLimits(level: TrustLevel, counts: SubmissionCounts): LimitVerdict {
  const limits = SUBMISSION_LIMITS[level]
  const remaining = {
    waiting: Math.max(0, limits.waiting - counts.waiting),
    day: Math.max(0, limits.perDay - counts.day),
    week: Math.max(0, limits.perWeek - counts.week),
  }
  if (counts.waiting >= limits.waiting) {
    return {
      allowed: false,
      reason: "waiting",
      message: `You already have ${limits.waiting} submission${limits.waiting === 1 ? "" : "s"} waiting for review.`,
    }
  }
  if (counts.day >= limits.perDay) {
    return {
      allowed: false,
      reason: "day",
      message: `You have reached the daily limit of ${limits.perDay} submissions.`,
    }
  }
  if (counts.week >= limits.perWeek) {
    return {
      allowed: false,
      reason: "week",
      message: `You have reached the weekly limit of ${limits.perWeek} submissions.`,
    }
  }
  return { allowed: true, remaining }
}
