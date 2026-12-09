/**
 * Read time, one formula for the editor, the actions and the publisher.
 *
 * words / 200, rounded, never below 1. A manual override wins when it is a whole
 * number between 1 and 60; anything else falls back to the calculation, so a
 * client cannot store 0 or 10,000.
 *
 * Client-safe: no database, no server imports.
 */

export const WORDS_PER_MINUTE = 200
export const MIN_OVERRIDE = 1
export const MAX_OVERRIDE = 60

export function automaticReadTime(wordCount: number): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 1
  return Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE))
}

export function resolveReadTime(wordCount: number, override?: number | null): number {
  if (
    typeof override === "number" &&
    Number.isInteger(override) &&
    override >= MIN_OVERRIDE &&
    override <= MAX_OVERRIDE
  ) {
    return override
  }
  return automaticReadTime(wordCount)
}

/** Counts words in plain text the way the rest of the studio does. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** The override if it is a usable minute count, otherwise null. */
export function validOverride(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null
  if (value < MIN_OVERRIDE || value > MAX_OVERRIDE) return null
  return value
}
