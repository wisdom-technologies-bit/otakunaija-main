import type { Metadata } from "next"
import Link from "next/link"
import { PublicContributorChrome } from "@/components/contributors/contributor-chrome"
import { VerifyClient } from "@/components/contributors/verify-client"

export const metadata: Metadata = {
  title: "Signing in",
  robots: { index: false, follow: false },
  // The token is in the query string; never leak it to another origin.
  referrer: "no-referrer",
}

export const dynamic = "force-dynamic"

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>
}) {
  const { token, error } = await searchParams

  return (
    <PublicContributorChrome>
      <div className="mx-auto max-w-lg px-4 py-12 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Sign in</h1>

        <div className="mt-8">
          {error === "expired" ? (
            <div className="rounded-xl border border-border bg-card p-6">
              <h2 className="font-display text-lg font-semibold">That link has expired</h2>
              <p className="mt-2 text-sm text-foreground/80">Sign-in links work once and last 15 minutes.</p>
              <p className="mt-4 text-sm">
                <Link href="/contributors/join" className="font-medium text-primary underline underline-offset-2">
                  Request a new link
                </Link>
              </p>
            </div>
          ) : token ? (
            <VerifyClient token={token} />
          ) : (
            <div className="rounded-xl border border-border bg-card p-6">
              <h2 className="font-display text-lg font-semibold">Open the link from your email</h2>
              <p className="mt-2 text-sm leading-relaxed text-foreground/80">
                This page signs you in when it is opened from the link we emailed you. Links work once and expire
                after 15 minutes.
              </p>
              <p className="mt-4 text-sm">
                <Link href="/contributors/join" className="font-medium text-primary underline underline-offset-2">
                  Request a new link
                </Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </PublicContributorChrome>
  )
}
