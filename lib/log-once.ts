/**
 * Log a background failure once per message per process.
 *
 * Publishing, saving and emailing all have steps that must not fail the user's
 * action: a revision checkpoint, a mention row rewrite, a push notification, a
 * receipt email. Swallowing those errors outright hides real bugs forever, and
 * logging every occurrence floods the log on a busy page. So: the first
 * occurrence of each distinct message is logged, the rest are dropped.
 *
 * This function never throws, which is what makes it safe in a `.catch`.
 */
const logged = new Set<string>()

export function logOnce(scope: string, error: unknown): void {
  try {
    const message = error instanceof Error ? error.message : String(error)
    const key = `${scope}:${message}`
    if (logged.has(key)) return
    logged.add(key)
    console.error(`[${scope}] ${message}`)
  } catch {
    // Logging must never be the reason something else fails.
  }
}

/** Clear the memory of what has been logged. Tests only. */
export function resetLogOnce(): void {
  logged.clear()
}
