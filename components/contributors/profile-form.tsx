"use client"

import { useActionState, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import Image from "next/image"
import { Loader2, Upload } from "lucide-react"
import {
  deleteAccountAction,
  signOutEverywhereAction,
  updateProfileAction,
  type FormState,
} from "@/app/actions/contributors"
import { BIO_MAX } from "@/lib/contributors/constants"
import type { ContributorRow } from "@/lib/contributors/repo"

const initialState: FormState = { ok: false, message: "" }

function SaveButton({ label = "Save profile" }: { label?: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {pending ? "Saving" : label}
    </button>
  )
}

function FieldError({ state, field }: { state: FormState; field: string }) {
  if (state.ok || state.field !== field || !state.message) return null
  return (
    <p role="alert" className="mt-1 text-xs text-destructive">
      {state.message}
    </p>
  )
}

export function ProfileForm({
  contributor,
  slugLocked,
}: {
  contributor: ContributorRow
  slugLocked: boolean
}) {
  const [state, formAction] = useActionState(updateProfileAction, initialState)
  const [avatarUrl, setAvatarUrl] = useState(contributor.avatar_url ?? "")
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [bioLength, setBioLength] = useState((contributor.bio ?? "").length)
  const fileRef = useRef<HTMLInputElement>(null)

  const links = contributor.links ?? []

  const uploadAvatar = async (file: File) => {
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      const body = new FormData()
      body.set("file", file)
      body.set("kind", "avatar")
      const response = await fetch("/api/contributor/upload", { method: "POST", body })
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null
      if (response.ok && payload?.ok && payload.url) {
        setAvatarUrl(payload.url)
      } else {
        setAvatarError(payload?.error || "Upload failed.")
      }
    } catch {
      setAvatarError("Upload failed. Check your connection.")
    } finally {
      setAvatarBusy(false)
    }
  }

  return (
    <div className="space-y-10">
      <form action={formAction} className="space-y-6">
        <input type="hidden" name="avatarUrl" value={avatarUrl} />

        <div>
          <span className="block text-sm font-medium text-foreground">Avatar</span>
          <div className="mt-2 flex items-center gap-4">
            <div className="relative h-16 w-16 overflow-hidden rounded-full border border-border bg-muted">
              {avatarUrl ? (
                <Image src={avatarUrl} alt="" fill sizes="64px" className="object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                  No image
                </span>
              )}
            </div>
            <div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={avatarBusy}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-card disabled:opacity-60"
              >
                {avatarBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {avatarBusy ? "Uploading" : "Upload avatar"}
              </button>
              <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG or WebP, up to 2 MB.</p>
              {avatarError ? (
                <p role="alert" className="mt-1 text-xs text-destructive">
                  {avatarError}
                </p>
              ) : null}
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void uploadAvatar(file)
            }}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="displayName" className="block text-sm font-medium">
              Display name
            </label>
            <input
              id="displayName"
              name="displayName"
              defaultValue={contributor.display_name}
              maxLength={80}
              required
              className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <FieldError state={state} field="displayName" />
          </div>
          <div>
            <label htmlFor="slug" className="block text-sm font-medium">
              Public name (URL)
            </label>
            <input
              id="slug"
              name="slug"
              defaultValue={contributor.slug}
              readOnly={slugLocked}
              maxLength={60}
              className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none read-only:opacity-60 focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {slugLocked
                ? "Fixed now that you have a published article."
                : `Your author page: /authors/${contributor.slug}`}
            </p>
            <FieldError state={state} field="slug" />
          </div>
        </div>

        <div>
          <label htmlFor="bio" className="block text-sm font-medium">
            Bio
          </label>
          <textarea
            id="bio"
            name="bio"
            defaultValue={contributor.bio ?? ""}
            maxLength={BIO_MAX}
            rows={4}
            onChange={(event) => setBioLength(event.target.value.length)}
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {bioLength} / {BIO_MAX}
          </p>
          <FieldError state={state} field="bio" />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="country" className="block text-sm font-medium">
              Country (optional)
            </label>
            <input
              id="country"
              name="country"
              defaultValue={contributor.country ?? ""}
              maxLength={60}
              className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label htmlFor="airtmEmail" className="block text-sm font-medium">
              Airtm email (optional)
            </label>
            <input
              id="airtmEmail"
              name="airtmEmail"
              type="email"
              defaultValue={contributor.airtm_email ?? ""}
              maxLength={320}
              className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Used for payouts later; not verified yet.
            </p>
            <FieldError state={state} field="airtmEmail" />
          </div>
        </div>

        <fieldset>
          <legend className="text-sm font-medium">Links (up to 4, https only)</legend>
          <div className="mt-2 space-y-2">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="flex min-w-0 gap-2">
                <input
                  name={`link_url_${index}`}
                  defaultValue={links[index]?.url ?? ""}
                  placeholder="https://"
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <input
                  name={`link_label_${index}`}
                  defaultValue={links[index]?.label ?? ""}
                  placeholder="Label"
                  className="w-24 shrink-0 rounded-lg border border-border bg-background px-3 py-2 text-sm sm:w-32 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ))}
          </div>
          <FieldError state={state} field="links" />
        </fieldset>

        {state.message ? (
          <p
            role="status"
            className={
              state.ok
                ? "rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
                : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            }
          >
            {state.message}
          </p>
        ) : null}

        <SaveButton />
      </form>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-foreground/75">
          Download everything we hold about your account as JSON, or sign out of every device.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a
            href="/api/contributor/export"
            className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-background"
          >
            Export my data
          </a>
          <form action={signOutEverywhereAction}>
            <button
              type="submit"
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-background"
            >
              Sign out everywhere
            </button>
          </form>
        </div>
      </section>

      <DeleteAccountSection />
    </div>
  )
}

function DeleteAccountSection() {
  const [state, formAction] = useActionState(deleteAccountAction, initialState)
  return (
    <section className="rounded-xl border border-destructive/40 bg-destructive/5 p-5">
      <h2 className="font-display text-base font-semibold text-destructive">Delete my account</h2>
      <p className="mt-1 text-sm leading-relaxed text-foreground/75">
        This removes your personal details and your unpublished drafts. Articles that were already published stay
        online with the byline replaced by &ldquo;OtakuNaija Contributor&rdquo;. This cannot be undone.
      </p>
      <form action={formAction} className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="confirm" className="block text-xs font-medium text-foreground/80">
            Type DELETE to confirm
          </label>
          <input
            id="confirm"
            name="confirm"
            autoComplete="off"
            className="mt-1 w-40 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-destructive focus:ring-2 focus:ring-destructive/20"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground hover:bg-destructive/90"
        >
          Delete account
        </button>
      </form>
      {state.message && !state.ok ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {state.message}
        </p>
      ) : null}
    </section>
  )
}
