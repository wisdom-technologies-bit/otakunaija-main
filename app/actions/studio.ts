"use server"

/**
 * Studio notification actions. All scoped by the verified contributor session;
 * the id from the form is never trusted on its own.
 */
import { revalidatePath } from "next/cache"
import { sql } from "@/lib/db"
import { requireContributorForAction } from "@/lib/contributors/session"
import { studioFeatures } from "@/lib/studio/features"

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const contributor = await requireContributorForAction()
  const id = Number(formData.get("id"))
  if (!Number.isInteger(id) || id <= 0) return

  const features = await studioFeatures()
  if (!features.notifications) return

  try {
    await sql`
      UPDATE contributor_notifications
         SET read_at = now()
       WHERE id = ${id}
         AND contributor_id = ${contributor.id}
         AND read_at IS NULL
    `
  } catch {
    return
  }
  revalidatePath("/contributor/notifications")
  revalidatePath("/contributor")
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const contributor = await requireContributorForAction()
  const features = await studioFeatures()
  if (!features.notifications) return

  try {
    await sql`
      UPDATE contributor_notifications
         SET read_at = now()
       WHERE contributor_id = ${contributor.id}
         AND read_at IS NULL
    `
  } catch {
    return
  }
  revalidatePath("/contributor/notifications")
  revalidatePath("/contributor")
}
