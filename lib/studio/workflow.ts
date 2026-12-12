/**
 * The editorial workflow, in one place.
 *
 * Prompt 54 Part 4.1. Before this file every screen decided for itself what a
 * status meant: the contributor dashboard knew that 'submitted' could become
 * 'changes_requested', the admin screen knew it could become 'approved', and
 * nothing knew the whole set. This module is the only place that answers "may
 * this move, and who may move it", so a new screen cannot invent a transition
 * that skips review.
 *
 * Pure: no database, no React, no env. lib/studio/workflow-repo.ts does the
 * writing and calls assertTransition first.
 */

export const WORKFLOW_STATUSES = [
  "draft",
  "submitted",
  "changes_requested",
  "approved",
  "scheduled",
  "published",
  "unpublished",
  "rejected",
  "withdrawn",
  "archived",
] as const

export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number]
export type WorkflowActor = "contributor" | "admin" | "system"

type Rule = {
  to: WorkflowStatus
  actors: WorkflowActor[]
  /** Shown when someone tries a move that is not allowed. */
  label: string
}

/**
 * The whole graph. A transition is allowed only when it appears here with the
 * actor asking for it; anything absent is refused rather than guessed.
 */
const RULES: Record<WorkflowStatus, Rule[]> = {
  draft: [
    { to: "submitted", actors: ["contributor", "admin"], label: "Submit for review" },
    { to: "withdrawn", actors: ["contributor"], label: "Withdraw" },
    { to: "archived", actors: ["admin"], label: "Archive" },
  ],
  submitted: [
    { to: "approved", actors: ["admin"], label: "Approve" },
    { to: "changes_requested", actors: ["admin"], label: "Request changes" },
    { to: "rejected", actors: ["admin"], label: "Reject" },
    { to: "withdrawn", actors: ["contributor"], label: "Withdraw" },
    { to: "draft", actors: ["admin"], label: "Send back to draft" },
  ],
  changes_requested: [
    { to: "submitted", actors: ["contributor", "admin"], label: "Resubmit" },
    { to: "withdrawn", actors: ["contributor"], label: "Withdraw" },
    { to: "rejected", actors: ["admin"], label: "Reject" },
  ],
  approved: [
    { to: "published", actors: ["admin"], label: "Publish now" },
    { to: "scheduled", actors: ["admin"], label: "Schedule" },
    { to: "changes_requested", actors: ["admin"], label: "Request changes" },
    { to: "draft", actors: ["admin"], label: "Send back to draft" },
    { to: "withdrawn", actors: ["contributor"], label: "Withdraw" },
  ],
  scheduled: [
    { to: "published", actors: ["admin", "system"], label: "Publish" },
    { to: "approved", actors: ["admin"], label: "Unschedule" },
    { to: "changes_requested", actors: ["admin"], label: "Request changes" },
    { to: "withdrawn", actors: ["contributor"], label: "Withdraw" },
  ],
  published: [
    { to: "archived", actors: ["admin"], label: "Archive" },
  ],
  // A contributor post that was taken down. It is not a draft: the words still
  // exist and can be published again, which is why unpublishContributorPost
  // keeps the submission.
  unpublished: [
    { to: "published", actors: ["admin"], label: "Publish again" },
    { to: "archived", actors: ["admin"], label: "Archive" },
    { to: "draft", actors: ["admin"], label: "Reopen as draft" },
  ],
  rejected: [
    { to: "draft", actors: ["admin"], label: "Reopen as draft" },
  ],
  withdrawn: [
    { to: "draft", actors: ["contributor", "admin"], label: "Reopen as draft" },
  ],
  archived: [
    { to: "published", actors: ["admin"], label: "Restore" },
  ],
}

export function isWorkflowStatus(value: string): value is WorkflowStatus {
  return (WORKFLOW_STATUSES as readonly string[]).includes(value)
}

export function allowedTransitions(from: WorkflowStatus, actor: WorkflowActor): WorkflowStatus[] {
  return (RULES[from] ?? []).filter((rule) => rule.actors.includes(actor)).map((rule) => rule.to)
}

export function transitionLabel(from: WorkflowStatus, to: WorkflowStatus): string | null {
  const rule = (RULES[from] ?? []).find((candidate) => candidate.to === to)
  return rule ? rule.label : null
}

export type TransitionCheck =
  | { ok: true; label: string }
  | { ok: false; reason: string }

/**
 * The one question the app asks before writing a status.
 *
 * `scheduleAt` is only consulted for a move into 'scheduled': a schedule in the
 * past would publish immediately and surprise the editor, so it is refused here
 * rather than by the publisher minutes later.
 */
export function assertTransition(
  from: WorkflowStatus,
  to: WorkflowStatus,
  actor: WorkflowActor,
  options: { scheduleAt?: Date | null; now?: Date } = {},
): TransitionCheck {
  if (from === to) return { ok: false, reason: `Already ${labelFor(from)}.` }

  const rule = (RULES[from] ?? []).find((candidate) => candidate.to === to)
  if (!rule) {
    return {
      ok: false,
      reason: `A ${labelFor(from)} submission cannot become ${labelFor(to)}.`,
    }
  }
  if (!rule.actors.includes(actor)) {
    return { ok: false, reason: `Only an editor can ${rule.label.toLowerCase()}.` }
  }

  if (to === "scheduled") {
    const now = options.now ?? new Date()
    const at = options.scheduleAt ?? null
    if (!at || Number.isNaN(at.getTime())) {
      return { ok: false, reason: "Choose a date and time to publish." }
    }
    if (at.getTime() <= now.getTime()) {
      return { ok: false, reason: "That time has already passed. Pick a time in the future." }
    }
    const yearOut = now.getTime() + 365 * 24 * 60 * 60 * 1000
    if (at.getTime() > yearOut) {
      return { ok: false, reason: "A schedule more than a year away is almost certainly a typo." }
    }
  }

  if (to === "published" && from === "archived") {
    // Restoring is allowed, but the caller must also clear archived_at; the
    // repository does that in the same transaction.
    return { ok: true, label: rule.label }
  }

  return { ok: true, label: rule.label }
}

export function labelFor(status: WorkflowStatus): string {
  switch (status) {
    case "draft":
      return "draft"
    case "submitted":
      return "submitted"
    case "changes_requested":
      return "changes requested"
    case "approved":
      return "approved"
    case "scheduled":
      return "scheduled"
    case "published":
      return "published"
    case "unpublished":
      return "unpublished"
    case "rejected":
      return "rejected"
    case "withdrawn":
      return "withdrawn"
    case "archived":
      return "archived"
  }
}

/** The badge an admin or contributor sees, in one vocabulary. */
export function statusTone(status: WorkflowStatus): "neutral" | "progress" | "good" | "warn" | "bad" {
  switch (status) {
    case "draft":
    case "withdrawn":
      return "neutral"
    case "submitted":
    case "scheduled":
      return "progress"
    case "approved":
    case "published":
      return "good"
    case "unpublished":
      return "warn"
    case "changes_requested":
      return "warn"
    case "rejected":
    case "archived":
      return "bad"
  }
}

/**
 * Part 4.7, the public-leak guarantee, as one predicate.
 *
 * A post is public only when it has a real publication time in the past and no
 * archive stamp. A future `published_at` is a schedule, not a publication; an
 * `archived_at` wins over everything. Every public surface (reader page, blog
 * index, topic pages, sitemap, RSS, search, related cards) asks this question
 * instead of trusting that a row "looks" published.
 */
export function isPubliclyVisible(
  post: { published_at?: string | Date | null; archived_at?: string | Date | null },
  now: Date = new Date(),
): boolean {
  if (post.archived_at) return false
  if (!post.published_at) return false
  const at = post.published_at instanceof Date ? post.published_at : new Date(post.published_at)
  if (Number.isNaN(at.getTime())) return false
  return at.getTime() <= now.getTime()
}

/** True while the 6-hour breaking window is open (Part 2 badge, Part 4.5). */
export function isBreaking(until: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!until) return false
  const at = until instanceof Date ? until : new Date(until)
  if (Number.isNaN(at.getTime())) return false
  return at.getTime() > now.getTime()
}
