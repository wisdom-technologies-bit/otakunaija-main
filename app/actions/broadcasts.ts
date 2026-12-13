"use server"

/**
 * Editor broadcasts.
 *
 * Admin only, enforced here rather than in the component: the form is one
 * caller, but an action is a public endpoint. Every export is async.
 */

import { revalidatePath } from "next/cache"
import { requireAdminSession } from "@/lib/contributors/session"
import { archiveBroadcast, createBroadcast, type BroadcastLevel } from "@/lib/contributors/broadcasts"
import { queueBroadcastEmails } from "@/lib/contributors/broadcast-email"

const LEVELS: BroadcastLevel[] = ["info", "notice", "urgent"]

export async function createBroadcastAction(input: {
  title: string
  bodyMd: string
  level: string
  expiresInDays?: number | null
  /** Prompt 54 Part 1.3: "dashboard" (as before) or "dashboard_email". */
  delivery?: "dashboard" | "dashboard_email"
}): Promise<{ ok: true; queued?: number } | { ok: false; error: string }> {
  const session = await requireAdminSession()

  const level = LEVELS.includes(input.level as BroadcastLevel) ? (input.level as BroadcastLevel) : "info"
  const days = input.expiresInDays ?? null
  const expiresAt =
    typeof days === "number" && Number.isFinite(days) && days > 0
      ? new Date(Date.now() + Math.min(days, 365) * 86_400_000)
      : null

  const delivery = input.delivery === "dashboard_email" ? "dashboard_email" : "dashboard"
  const outcome = await createBroadcast({
    title: input.title,
    bodyMd: input.bodyMd,
    level,
    createdBy: session.email,
    expiresAt,
    delivery,
  })
  if (!outcome.ok) return outcome

  // Queue the email copy only when the admin asked for it. Nothing is sent
  // here: the queue is drained by the per-minute cron, throttled, so a note to
  // 400 writers does not arrive as 400 messages in one second.
  let queued = 0
  if (delivery === "dashboard_email") {
    const result = await queueBroadcastEmails(outcome.id)
    queued = result.queued
  }

  revalidatePath("/admin/broadcasts")
  revalidatePath("/contributor")
  return { ok: true, queued }
}

export async function archiveBroadcastAction(id: number): Promise<{ ok: boolean }> {
  await requireAdminSession()
  const archived = await archiveBroadcast(id)
  revalidatePath("/admin/broadcasts")
  revalidatePath("/contributor")
  return { ok: archived }
}
