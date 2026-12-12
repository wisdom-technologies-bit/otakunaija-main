"use client"

/**
 * "Report an error" at the foot of every article, legacy posts included.
 *
 * Prompt 54 Part 3.3. When the reader has text selected, the quote is prefilled
 * from the selection so the report points at the exact passage. A hidden field
 * catches bots, and the action rate limits per IP and per article.
 *
 * Nothing here publishes anything: an accepted report becomes a correction only
 * when an editor writes one.
 */

import { useEffect, useRef, useState, useTransition } from "react"
import { Flag } from "lucide-react"
import { reportArticleErrorAction } from "@/app/actions/article-feedback"

export function ReportError({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState("")
  const [contact, setContact] = useState("")
  const [quote, setQuote] = useState("")
  const [honeypot, setHoneypot] = useState("")
  const [state, setState] = useState<"idle" | "sent" | "error">("idle")
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()
  const messageRef = useRef<HTMLTextAreaElement | null>(null)

  // Capture the selection at the moment the form opens: by the time the reader
  // has typed, the browser has usually dropped it.
  useEffect(() => {
    if (!open) return
    const selection = window.getSelection()
    const text = selection?.toString().trim() ?? ""
    if (text.length >= 8 && text.length <= 500) setQuote(text)
    messageRef.current?.focus()
  }, [open])

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    startTransition(async () => {
      const result = await reportArticleErrorAction({
        slug,
        message,
        quote: quote || null,
        contact: contact || null,
        honeypot,
      })
      if (result.ok) {
        setState("sent")
        setMessage("")
        setContact("")
        setQuote("")
      } else {
        setState("error")
        setError(result.error)
      }
    })
  }

  if (state === "sent") {
    return (
      <section id="report-error" data-print="hide" className="mt-10 rounded-xl border border-border bg-muted/40 p-4">
        <p className="text-sm" role="status">
          Thank you. An editor will look at it. Nothing changes on the article until they have checked it.
        </p>
      </section>
    )
  }

  return (
    <section id="report-error" data-print="hide" className="mt-10 rounded-xl border border-border bg-card p-4">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          <Flag aria-hidden="true" className="h-4 w-4" />
          Report an error in this article
        </button>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-sm font-semibold">Report an error</p>

          {quote ? (
            <p className="rounded-lg border-l-2 border-primary bg-muted/60 px-3 py-2 text-xs italic text-muted-foreground">
              “{quote.slice(0, 200)}
              {quote.length > 200 ? "…" : ""}”
            </p>
          ) : null}

          <label className="block text-xs font-medium" htmlFor="report-message">
            What is wrong?
          </label>
          <textarea
            id="report-message"
            ref={messageRef}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            required
            minLength={3}
            maxLength={1000}
            rows={3}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            placeholder="The episode number is wrong, the studio is misnamed, the date is off…"
          />

          <label className="block text-xs font-medium" htmlFor="report-contact">
            Your email, if you would like a reply (optional)
          </label>
          <input
            id="report-contact"
            type="email"
            value={contact}
            onChange={(event) => setContact(event.target.value)}
            maxLength={320}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            autoComplete="email"
          />

          {/* Honeypot: off-screen, not hidden from the accessibility tree by
              display:none alone, and never announced. */}
          <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden">
            <label htmlFor="report-website">Website</label>
            <input
              id="report-website"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(event) => setHoneypot(event.target.value)}
            />
          </div>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={pending || message.trim().length < 3}
              className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {pending ? "Sending…" : "Send report"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-muted-foreground underline underline-offset-4"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
