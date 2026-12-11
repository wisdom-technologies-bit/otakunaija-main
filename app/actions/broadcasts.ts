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

const LEVELS: BroadcastLevel[] = ["info", "notice", "urgent"]

export async function createBroadcastAction(input: {
  title: string
  bodyMd: string
  level: string
  expiresInDays?: number | null
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireAdminSession()

  const level = LEVELS.includes(input.level as BroadcastLevel) ? (input.level as BroadcastLevel) : "info"
  const days = input.expiresInDays ?? null
  const expiresAt =
    typeof days === "number" && Number.isFinite(days) && days > 0
      ? new Date(Date.now() + Math.min(days, 365) * 86_400_000)
      : null

  const outcome = await createBroadcast({
    title: input.title,
    bodyMd: input.bodyMd,
    level,
    createdBy: session.email,
    expiresAt,
  })
  if (!outcome.ok) return outcome

  revalidatePath("/admin/broadcasts")
  revalidatePath("/contributor")
  return { ok: true }
}

export async function archiveBroadcastAction(id: number): Promise<{ ok: boolean }> {
  await requireAdminSession()
  const archived = await archiveBroadcast(id)
  revalidatePath("/admin/broadcasts")
  revalidatePath("/contributor")
  return { ok: archived }
}
