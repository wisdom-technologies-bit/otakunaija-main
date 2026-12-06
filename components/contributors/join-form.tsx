"use client"

import { useActionState } from "react"
import { useFormStatus } from "react-dom"
import Link from "next/link"
import Script from "next/script"
import { CheckCircle2, Loader2 } from "lucide-react"
import { requestSignInAction, type FormState } from "@/app/actions/contributors"

const initialState: FormState = { ok: false, message: "" }

function SubmitButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {pending ? "Sending link" : "Email me a sign-in link"}
    </button>
  )
}

export function JoinForm({ siteKey }: { siteKey: string | null }) {
  const [state, formAction] = useActionState(requestSignInAction, initialState)

  if (state.ok) {
    return (
      <div className="rounded-xl border border-border bg-card p-6">
        <CheckCircle2 className="h-6 w-6 text-primary" aria-hidden="true" />
        <h2 className="mt-3 font-display text-lg font-semibold">Check your email</h2>
        <p className="mt-2 text-sm leading-relaxed text-foreground/80">{state.message}</p>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Nothing arrived? Check spam, then{" "}
          <Link href="/contributors/join" className="underline underline-offset-2 hover:text-primary">
            try again
          </Link>{" "}
          in a few minutes.
        </p>
      </div>
    )
  }

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-foreground">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          maxLength={320}
          placeholder="you@example.com"
          className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-base text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <p className="mt-1.5 text-xs text-muted-foreground">
          We only use it to sign you in and to tell you about your submissions.
        </p>
      </div>

      {/* Honeypot: hidden from people, irresistible to bots. */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <label className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/80">
        <input
          type="checkbox"
          name="acceptTerms"
          required
          className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
        />
        <span>
          I have read and accept the{" "}
          <Link href="/contributors/terms" className="underline underline-offset-2 hover:text-primary">
            contributor terms
          </Link>{" "}
          and the{" "}
          <Link href="/contributors/guidelines" className="underline underline-offset-2 hover:text-primary">
            guidelines
          </Link>
          .
        </span>
      </label>

      {siteKey ? (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js"
            strategy="afterInteractive"
            async
            defer
          />
          <div className="cf-turnstile" data-sitekey={siteKey} data-theme="auto" />
        </>
      ) : null}

      {state.message && !state.ok ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}

      <SubmitButton />

      <p className="text-xs leading-relaxed text-muted-foreground">
        Already have an account? Use the same form. We never tell anyone whether an address is registered.
      </p>
    </form>
  )
}
