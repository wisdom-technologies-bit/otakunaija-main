"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Loader2 } from "lucide-react"

/**
 * Redeems the token in the URL with a POST, then navigates to the dashboard.
 * The token is never rendered, never put in a heading, and never logged.
 */
export function VerifyClient({ token }: { token: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const response = await fetch("/api/contributors/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
          credentials: "same-origin",
          cache: "no-store",
        })
        const payload = (await response.json().catch(() => null)) as
          | { ok?: boolean; redirect?: string; error?: string }
          | null
        if (cancelled) return
        if (response.ok && payload?.ok && payload.redirect) {
          router.replace(payload.redirect)
          return
        }
        setError(payload?.error || "This sign-in link is not valid or has expired.")
      } catch {
        setError("We could not reach the server. Check your connection and try again.")
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [token, router])

  if (error) {
    return (
      <div className="rounded-xl border border-border bg-card p-6">
        <h2 className="font-display text-lg font-semibold">That link did not work</h2>
        <p role="alert" className="mt-2 text-sm leading-relaxed text-foreground/80">
          {error}
        </p>
        <p className="mt-4 text-sm">
          <Link href="/contributors/join" className="font-medium text-primary underline underline-offset-2">
            Request a new sign-in link
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <p className="flex items-center gap-2 text-sm text-foreground/80">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Signing you in
      </p>
    </div>
  )
}
