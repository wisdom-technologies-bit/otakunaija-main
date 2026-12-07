import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Bell, CheckCheck } from "lucide-react"
import { getContributor } from "@/lib/contributors/session"
import { listNotifications } from "@/lib/studio/queries"
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/actions/studio"
import { formatRelativeTime } from "@/lib/post-meta"

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function NotificationsPage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor%2Fnotifications")

  const { rows, unread, available } = await listNotifications(contributor.id)

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {unread > 0 ? `${unread} unread` : "You are all caught up."}
          </p>
        </div>
        {unread > 0 ? (
          <form action={markAllNotificationsReadAction}>
            <button
              type="submit"
              className="studio-tap inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold hover:bg-muted"
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" /> Mark all read
            </button>
          </form>
        ) : null}
      </header>

      {!available ? (
        <p className="rounded-xl border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
          In-app notifications are waiting on a database update. Your email notifications still work.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <div className="studio-card px-4 py-12 text-center">
          <Bell className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 text-sm text-muted-foreground">
            Nothing yet. You will hear here when an editor reviews an article.
          </p>
        </div>
      ) : (
        <ul className="studio-card divide-y divide-border">
          {rows.map((notification) => (
            <li key={notification.id} className={`flex items-start gap-3 px-4 py-3 ${notification.readAt ? "" : "bg-primary/5"}`}>
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.readAt ? "bg-transparent" : "bg-primary"}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{notification.title}</p>
                {notification.body ? <p className="text-xs text-muted-foreground">{notification.body}</p> : null}
                <p className="mt-1 text-[11px] text-muted-foreground">{formatRelativeTime(notification.createdAt)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {notification.href ? (
                  <Link href={notification.href} className="studio-tap rounded-md px-2 py-1 text-xs font-semibold text-primary hover:underline">
                    Open
                  </Link>
                ) : null}
                {!notification.readAt ? (
                  <form action={markNotificationReadAction}>
                    <input type="hidden" name="id" value={notification.id} />
                    <button type="submit" className="studio-tap rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                      Mark read
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
