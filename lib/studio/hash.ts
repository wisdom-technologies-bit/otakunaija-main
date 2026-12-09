import { createHash } from "node:crypto"

/**
 * Short, stable fingerprint of a stored document.
 *
 * `posts` has no version column, so the admin studio uses this as its base for
 * optimistic concurrency: if the stored JSON no longer hashes to what this tab
 * read, the save is refused instead of overwriting the other copy.
 */
export function hashContent(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex").slice(0, 16)
}
