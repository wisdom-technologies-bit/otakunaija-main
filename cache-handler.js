/**
 * Next.js cache handler for the Enzonic runtime.
 *
 * Next's default handler writes the prerender cache to `<distDir>/cache`, which
 * does not exist and cannot be created inside the deployed bundle, so every
 * revalidated page logged:
 *
 *   Failed to update prerender cache for <page> Error: ENOENT: no such file or
 *   directory, mkdir '/var/task/.next/cache'
 *
 * The write is a warning rather than a failure, but nothing was ever cached, so
 * each ISR page (revalidate 60s–3600s) re-rendered from Postgres on every hit
 * and the logs filled with one warning per page per request.
 *
 * This handler keeps those entries in process memory instead: no filesystem, no
 * warnings, and ISR still serves cached pages within an instance. The trade-off
 * is that a cold start or a different instance starts with an empty cache and
 * renders once before caching again, which is the same behaviour as before but
 * without the noise.
 */
const MAX_ENTRIES = 500

/** key -> { value, lastModified, tags } */
const entries = new Map()

function evictOldest() {
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value
    if (oldest === undefined) return
    entries.delete(oldest)
  }
}

class MemoryCacheHandler {
  constructor(options) {
    this.options = options ?? {}
  }

  async get(key) {
    const entry = entries.get(key)
    if (!entry) return null
    return { lastModified: entry.lastModified, value: entry.value, tags: entry.tags }
  }

  async set(key, data, ctx) {
    const tags = Array.isArray(ctx?.tags) ? ctx.tags : []
    entries.set(key, { value: data, lastModified: Date.now(), tags })
    evictOldest()
  }

  async revalidateTag(tags) {
    const list = typeof tags === "string" ? [tags] : (tags ?? [])
    if (list.length === 0) return
    for (const [key, entry] of entries) {
      if (entry.tags.some((tag) => list.includes(tag))) entries.delete(key)
    }
  }

  resetRequestCache() {}
}

module.exports = MemoryCacheHandler
