"use client"

/**
 * The editor's broadcast composer and history.
 *
 * One screen: write a note, pick how loud it is, optionally give it an end date,
 * then see what is live and what has been archived. Archiving keeps the record
 * rather than deleting it, because "did we tell writers about this?" is a
 * question people ask later.
 */

import { useState, useTransition } from "react"
import { archiveBroadcastAction, createBroadcastAction } from "@/app/actions/broadcasts"
import type { Broadcast, BroadcastLevel } from "@/lib/contributors/broadcasts"

const LEVEL_LABELS: Record<BroadcastLevel, string> = {
  info: "Info",
  notice: "Notice",
  urgent: "Urgent",
}

const LEVEL_CLASSES: Record<BroadcastLevel, string> = {
  info: "border-sky-500/40 bg-sky-500/10",
  notice: "border-amber-500/40 bg-amber-500/10",
  urgent: "border-red-500/40 bg-red-500/10",
}

type Row = Broadcast & { archivedAt: Date | null }

export function BroadcastsManager({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initial)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [level, setLevel] = useState<BroadcastLevel>("info")
  const [days, setDays] = useState("")
  const [delivery, setDelivery] = useState<"dashboard" | "dashboard_email">("dashboard")
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, startTransition] = useTransition()

  const send = () => {
    setError(null)
    setSent(false)
    startTransition(async () => {
      const outcome = await createBroadcastAction({
        title,
        bodyMd: body,
        level,
        expiresInDays: days.trim() === "" ? null : Number(days),
        delivery,
      })
      if (!outcome.ok) {
        setError(outcome.error)
        return
      }
      // Re-read from the server on the next render; this optimistic row keeps
      // the list honest until it arrives.
      setRows((current) => [
        {
          id: -Date.now(),
          title: title.trim(),
          bodyMd: body,
          level,
          createdBy: "you",
          createdAt: new Date(),
          expiresAt: null,
          archivedAt: null,
        },
        ...current,
      ])
      setTitle("")
      setBody("")
      setDays("")
      setSent(true)
      setDelivery("dashboard")
    })
  }

  const archive = (id: number) => {
    startTransition(async () => {
      const outcome = await archiveBroadcastAction(id)
      if (outcome.ok) {
        setRows((current) => current.map((row) => (row.id === id ? { ...row, archivedAt: new Date() } : row)))
      }
    })
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <section className="rounded-xl border border-border p-4">
        <h2 className="font-display text-lg font-semibold">New note</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Every signed-in writer sees this at the top of their dashboard. It is internal: readers never see it.
        </p>

        <label className="mt-4 block text-sm font-medium" htmlFor="broadcast-title">
          Title
        </label>
        <input
          id="broadcast-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={120}
          placeholder="Submission window closes Friday"
          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
        />

        <label className="mt-3 block text-sm font-medium" htmlFor="broadcast-body">
          Message
        </label>
        <textarea
          id="broadcast-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={5}
          maxLength={4000}
          placeholder="Two sentences, and what to do about it."
          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
        />

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-sm font-medium" htmlFor="broadcast-level">
              Level
            </label>
            <select
              id="broadcast-level"
              value={level}
              onChange={(event) => setLevel(event.target.value as BroadcastLevel)}
              className="mt-1 rounded-md border border-border bg-background px-2 py-2 text-sm"
            >
              {(Object.keys(LEVEL_LABELS) as BroadcastLevel[]).map((value) => (
                <option key={value} value={value}>
                  {LEVEL_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="broadcast-delivery">
              Delivery
            </label>
            <select
              id="broadcast-delivery"
              value={delivery}
              onChange={(event) => setDelivery(event.target.value as "dashboard" | "dashboard_email")}
              className="mt-1 rounded-md border border-border bg-background px-2 py-2 text-sm"
            >
              <option value="dashboard">Dashboard only</option>
              <option value="dashboard_email">Dashboard + email</option>
            </select>
            <span className="mt-1 block text-[11px] text-muted-foreground">
              Email goes to active writers only, throttled, and never to a suspended account.
            </span>
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="broadcast-days">
              Expires in (days)
            </label>
            <input
              id="broadcast-days"
              value={days}
              onChange={(event) => setDays(event.target.value.replace(/[^0-9]/g, ""))}
              placeholder="never"
              inputMode="numeric"
              className="mt-1 w-28 rounded-md border border-border bg-background px-2 py-2 text-sm"
            />
          </div>
        </div>

        {error ? <p className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">{error}</p> : null}
        {sent ? <p className="mt-3 text-sm text-muted-foreground">Sent. It is at the top of every writer&rsquo;s dashboard.</p> : null}

        <button
          type="button"
          onClick={send}
          disabled={pending || title.trim().length === 0}
          className="mt-4 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send to writers"}
        </button>
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold">History</h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {rows.map((row) => {
              const live = !row.archivedAt && (!row.expiresAt || new Date(row.expiresAt) > new Date())
              return (
                <li key={row.id} className={`rounded-xl border p-3 ${LEVEL_CLASSES[row.level]}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{row.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {LEVEL_LABELS[row.level]} · {row.createdBy} ·{" "}
                        {new Date(row.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                        {row.expiresAt
                          ? ` · expires ${new Date(row.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium" })}`
                          : ""}
                        {row.archivedAt ? " · archived" : ""}
                      </p>
                    </div>
                    {live ? (
                      <button
                        type="button"
                        onClick={() => archive(row.id)}
                        className="shrink-0 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium"
                      >
                        Archive
                      </button>
                    ) : (
                      <span className="shrink-0 text-xs text-muted-foreground">{row.archivedAt ? "Archived" : "Expired"}</span>
                    )}
                  </div>
                  {row.bodyMd ? <p className="mt-2 whitespace-pre-line text-sm">{row.bodyMd}</p> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
