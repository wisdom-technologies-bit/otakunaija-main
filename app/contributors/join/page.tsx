import type { Metadata } from "next"
import { PublicContributorChrome } from "@/components/contributors/contributor-chrome"
import { JoinForm } from "@/components/contributors/join-form"
import { turnstileSiteKey } from "@/lib/contributors/turnstile"
import { contributorAuthAvailable } from "@/lib/contributors/auth"

export const metadata: Metadata = {
  title: "Join the contributor program",
  description: "Sign up or sign in to write for OtakuNaija. Email only, no password.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export const dynamic = "force-dynamic"

export default function ContributorJoinPage() {
  const siteKey = turnstileSiteKey()
  const authAvailable = contributorAuthAvailable()

  return (
    <PublicContributorChrome>
      <div className="mx-auto max-w-lg px-4 py-12 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">Sign up or sign in</h1>
        <p className="mt-3 text-sm leading-relaxed text-foreground/75">
          One form for both. Enter your email and we send you a link that signs you in. New accounts start with a
          name taken from your email address; you can change it on your profile.
        </p>

        <div className="mt-8">
          {authAvailable ? (
            <JoinForm siteKey={siteKey} />
          ) : (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Sign-in is temporarily unavailable. Please try again later.
            </p>
          )}
        </div>

        <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
          By continuing you agree to the contributor terms and the guidelines. Earnings depend on the site&apos;s real
          ad revenue and are not guaranteed.
        </p>
      </div>
    </PublicContributorChrome>
  )
}
