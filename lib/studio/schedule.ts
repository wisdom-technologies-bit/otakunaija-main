/**
 * Scheduling times, in the editor's timezone.
 *
 * Prompt 54 Part 4.3. An editor picks a wall-clock time and a zone; this turns
 * that into one instant. The conversion goes through Intl rather than a fixed
 * offset, so a schedule that lands on the far side of a clock change still
 * fires at the time the editor saw on the page.
 */

export const DEFAULT_SCHEDULE_TZ = "Africa/Lagos"
/** A schedule that is already in the past is a publish, not a schedule. */
export const MIN_LEAD_MS = 2 * 60 * 1000

export type ScheduleParseResult =
  | { ok: true; at: Date; timezone: string }
  | { ok: false; reason: "bad_date" | "bad_timezone" | "too_soon" }

/** The offset, in ms, that `timezone` was at for the given instant. */
function zoneOffset(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"))
  return asUtc - instant.getTime()
}

/** True when the runtime knows this zone. */
export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

/** The instant a wall-clock time in `timezone` refers to. */
export function zonedToInstant(date: string, time: string, timezone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const naive = new Date(`${date}T${time}:00Z`)
  if (Number.isNaN(naive.getTime())) return null
  // Two passes: the first offset is computed at the naive instant, the second
  // at the corrected instant, which settles a time that sits inside a shift.
  let at = new Date(naive.getTime() - zoneOffset(naive, timezone))
  at = new Date(naive.getTime() - zoneOffset(at, timezone))
  return at
}

export function parseScheduleInput(input: {
  date: string
  time: string
  timezone?: string
  now?: Date
}): ScheduleParseResult {
  const timezone = (input.timezone || DEFAULT_SCHEDULE_TZ).trim()
  if (!isValidTimezone(timezone)) return { ok: false, reason: "bad_timezone" }
  const at = zonedToInstant(input.date, input.time, timezone)
  if (!at) return { ok: false, reason: "bad_date" }
  const now = input.now ?? new Date()
  if (at.getTime() - now.getTime() < MIN_LEAD_MS) return { ok: false, reason: "too_soon" }
  return { ok: true, at, timezone }
}

/** "Sun 13 Dec 2026, 09:30 (Africa/Lagos) · 08:30 UTC" */
export function describeSchedule(at: Date, timezone: string): { local: string; utc: string } {
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(at)
  const utc = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(at)
  return { local, utc: `${utc} UTC` }
}

export type ScheduleRow = { id: number; title: string | null; scheduledFor: Date | string | null }

/** Two items in the same minute is almost always a mistake worth showing. */
export function findScheduleConflicts(rows: ScheduleRow[]): Map<number, number[]> {
  const buckets = new Map<string, number[]>()
  for (const row of rows) {
    if (!row.scheduledFor) continue
    const at = new Date(row.scheduledFor)
    if (Number.isNaN(at.getTime())) continue
    const key = `${at.getUTCFullYear()}-${at.getUTCMonth()}-${at.getUTCDate()}-${at.getUTCHours()}-${at.getUTCMinutes()}`
    buckets.set(key, [...(buckets.get(key) ?? []), row.id])
  }
  const conflicts = new Map<number, number[]>()
  for (const ids of buckets.values()) {
    if (ids.length < 2) continue
    for (const id of ids) conflicts.set(id, ids.filter((other) => other !== id))
  }
  return conflicts
}
