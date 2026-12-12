/**
 * IndexNow, optional and silent.
 *
 * Prompt 54 Part 4.5. When INDEXNOW_KEY is set the site serves
 * /<key>.txt and tells the search engines about a URL the moment it changes.
 * When it is not set every function here is a no-op, so no deploy depends on it.
 *
 * The call has a short timeout and never throws: a search engine being slow must
 * never turn a publish into a failure.
 */
import { logOnce } from "@/lib/log-once"

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"

/** The key, or null when the feature is off. */
export function indexNowKey(): string | null {
  const key = (process.env.INDEXNOW_KEY ?? "").trim()
  return key.length >= 8 && key.length <= 128 ? key : null
}

/** The absolute URL of the key file this deployment serves. */
export function indexNowKeyPath(siteUrl: string, key: string): string {
  return new URL(`/${key}.txt`, siteUrl).toString()
}

/** The body IndexNow expects. Kept pure so it can be asserted in a test. */
export function buildIndexNowPayload(input: {
  host: string
  key: string
  keyLocation: string
  urls: string[]
}): { host: string; key: string; keyLocation: string; urlList: string[] } {
  return {
    host: input.host,
    key: input.key,
    keyLocation: input.keyLocation,
    urlList: input.urls.slice(0, 10_000),
  }
}

/**
 * Submit URLs. Returns whether the submission was accepted; never throws.
 * A failure is logged once, by the caller's own key, so a flapping endpoint
 * cannot fill the log.
 */
export async function submitToIndexNow(urls: string[], options: { timeoutMs?: number } = {}): Promise<boolean> {
  const key = indexNowKey()
  if (!key || urls.length === 0) return false
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://otakunaija.name.ng").replace(/\/$/, "")
  const host = new URL(siteUrl).host

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4000)
  try {
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(
        buildIndexNowPayload({ host, key, keyLocation: indexNowKeyPath(siteUrl, key), urls }),
      ),
      signal: controller.signal,
    })
    if (!response.ok) {
      logOnce("indexnow-status", new Error(`IndexNow answered ${response.status}`))
      return false
    }
    return true
  } catch (error) {
    logOnce("indexnow-failed", error)
    return false
  } finally {
    clearTimeout(timer)
  }
}
