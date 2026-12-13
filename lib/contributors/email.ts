/**
 * Contributor transactional email.
 *
 * Short, plain, and in the site's existing look (same colours and fonts as the
 * newsletter, see lib/newsletter/render/theme.ts). One recipient per send: the
 * address always comes from the contributor row or the sign-in form, never from
 * a request field that could be pointed at a third party. Nothing here can be
 * used as an open relay: there is no "send to" parameter in any action.
 *
 * Sending is skipped (and reported) when BREVO_API_KEY is unset, exactly like
 * the newsletter does, so local development never mails anyone.
 */

import { BrevoClient } from "@/lib/newsletter/brevo"
import { newsletterConfig } from "@/lib/newsletter/config"
import { COLORS, FONTS } from "@/lib/newsletter/render/theme"
import { REVIEW_SLA_DAYS } from "./constants"

export type ContributorEmailResult = { ok: boolean; skipped?: boolean; reason?: string }

function shell(input: { title: string; intro: string; body: string; cta?: { label: string; url: string } }): string {
  const cta = input.cta
    ? `<p style="margin:24px 0 8px"><a href="${input.cta.url}" style="display:inline-block;background:${COLORS.accent};color:${COLORS.onAccent};font-family:${FONTS.body};font-size:15px;font-weight:600;text-decoration:none;padding:12px 20px;border-radius:8px">${input.cta.label}</a></p>`
    : ""
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${input.title}</title></head>
<body style="margin:0;padding:0;background:${COLORS.paper}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.paper}">
    <tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
        <tr><td style="background:${COLORS.band};padding:18px 24px;border-radius:12px 12px 0 0">
          <span style="font-family:${FONTS.heading};font-size:18px;font-weight:700;color:#ffffff">Otaku<span style="color:${COLORS.accent}">Naija</span></span>
        </td></tr>
        <tr><td style="background:${COLORS.surface};padding:24px;border:1px solid ${COLORS.rule};border-top:0;border-radius:0 0 12px 12px">
          <h1 style="margin:0 0 12px;font-family:${FONTS.heading};font-size:21px;line-height:1.3;color:${COLORS.ink}">${input.title}</h1>
          <p style="margin:0 0 12px;font-family:${FONTS.body};font-size:15px;line-height:1.6;color:${COLORS.body}">${input.intro}</p>
          ${input.body}
          ${cta}
          <p style="margin:24px 0 0;font-family:${FONTS.body};font-size:12px;line-height:1.6;color:${COLORS.muted}">
            You are receiving this because you signed in to the OtakuNaija contributor program.
            Earnings from contributions depend on ad revenue and are not guaranteed.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 12px;font-family:${FONTS.body};font-size:15px;line-height:1.6;color:${COLORS.body}">${text}</p>`
}

function quote(text: string): string {
  return `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid ${COLORS.accent};background:${COLORS.accentSoft};font-family:${FONTS.body};font-size:14px;line-height:1.6;color:${COLORS.ink}">${escapeHtml(text)}</blockquote>`
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

async function send(input: {
  to: string
  subject: string
  title: string
  intro: string
  body: string
  cta?: { label: string; url: string }
  tag: string
}): Promise<ContributorEmailResult> {
  const config = newsletterConfig()
  if (!config.brevoApiKey) {
    return { ok: false, skipped: true, reason: "brevo_not_configured" }
  }
  const client = new BrevoClient(config)
  const html = shell(input)
  const text = [
    input.title,
    "",
    stripTags(input.intro),
    "",
    stripTags(input.body),
    input.cta ? `\n${input.cta.label}: ${input.cta.url}` : "",
    "",
    "Earnings from contributions depend on ad revenue and are not guaranteed.",
  ]
    .join("\n")
    .trim()

  const result = await client.sendTransactional({
    to: input.to,
    subject: input.subject,
    html,
    text,
    tags: ["contributor", input.tag],
  })
  return result.ok ? { ok: true } : { ok: false, reason: result.reason }
}

function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export async function sendSignInEmail(input: { to: string; url: string }): Promise<ContributorEmailResult> {
  return send({
    to: input.to,
    subject: "Your OtakuNaija sign-in link",
    title: "Sign in to OtakuNaija",
    intro: "Tap the button to sign in. The link works once and expires in 15 minutes.",
    body: paragraph("If you did not ask for this, you can ignore this email. Nobody can sign in without this link."),
    cta: { label: "Sign in", url: input.url },
    tag: "signin",
  })
}

export async function sendSubmissionReceivedEmail(input: {
  to: string
  title: string
  submissionId: number
  siteUrl: string
}): Promise<ContributorEmailResult> {
  return send({
    to: input.to,
    subject: "We received your submission",
    title: "Your article is with our editors",
    intro: `Thanks. We received “${escapeHtml(input.title)}” and an editor will look at it, usually within ${REVIEW_SLA_DAYS} days.`,
    body: paragraph("You can follow its status on your dashboard. If we need changes, we will email you the note."),
    cta: { label: "Open your dashboard", url: `${input.siteUrl}/contributor` },
    tag: "submission-received",
  })
}

export async function sendApprovedEmail(input: {
  to: string
  title: string
  url: string
}): Promise<ContributorEmailResult> {
  return send({
    to: input.to,
    subject: "Your article is live",
    title: "Published",
    intro: `“${escapeHtml(input.title)}” is live on OtakuNaija.`,
    body: paragraph("Views on your published posts are measured from the first day, so the history is there when the earnings program opens."),
    cta: { label: "Read it", url: input.url },
    tag: "approved",
  })
}

export async function sendChangesRequestedEmail(input: {
  to: string
  title: string
  note: string
  siteUrl: string
  /**
   * The open inline comments, so "request changes" carries the whole picture and
   * not only the summary note (prompt 54, Part 1.2). Each is plain text.
   */
  comments?: { quote: string; body: string }[]
}): Promise<ContributorEmailResult> {
  const commentBlock =
    input.comments && input.comments.length > 0
      ? paragraph(
          `${input.comments.length} inline ${input.comments.length === 1 ? "comment" : "comments"} on your text:`,
        ) +
        input.comments
          .slice(0, 10)
          .map(
            (comment, index) =>
              paragraph(
                `${index + 1}. ${comment.quote ? `“${escapeHtml(comment.quote.slice(0, 120))}” — ` : ""}${escapeHtml(
                  comment.body.slice(0, 300),
                )}`,
              ),
          )
          .join("")
      : ""

  return send({
    to: input.to,
    subject: "Changes requested on your submission",
    title: "An editor asked for changes",
    intro: `“${escapeHtml(input.title)}” needs a small change before it can be published.`,
    body: quote(input.note) + commentBlock,
    cta: { label: "Edit your submission", url: `${input.siteUrl}/contributor` },
    tag: "changes-requested",
  })
}

export async function sendRejectedEmail(input: {
  to: string
  title: string
  reason: string
}): Promise<ContributorEmailResult> {
  return send({
    to: input.to,
    subject: "Your submission was not accepted",
    title: "Not accepted this time",
    intro: `“${escapeHtml(input.title)}” was not accepted for publication.`,
    body: quote(input.reason) + paragraph("You are welcome to submit something else."),
    tag: "rejected",
  })
}

export async function sendSuspendedEmail(input: { to: string; reason?: string }): Promise<ContributorEmailResult> {
  return send({
    to: input.to,
    subject: "Your OtakuNaija contributor account is suspended",
    title: "Account suspended",
    intro: "Your contributor account has been suspended, so you cannot sign in or submit new articles.",
    body: input.reason ? quote(input.reason) : paragraph("Reply to this email if you think this is a mistake."),
    tag: "suspended",
  })
}

/**
 * The optional email copy of an editor's broadcast (prompt 54, Part 1.3).
 *
 * Same helper, same look, same one-recipient-per-send rule as every other
 * contributor email. The reason line is not decoration: a writer who gets mail
 * from the studio should be able to see in the first two lines why.
 */
export async function sendBroadcastEmail(input: {
  to: string
  title: string
  body: string
  level: string
  siteUrl: string
}): Promise<ContributorEmailResult> {
  const reason =
    input.level === "urgent"
      ? "An urgent note from the OtakuNaija editors. You are getting this because you write for us."
      : "A note from the OtakuNaija editors. You are getting this because you write for us."
  return send({
    to: input.to,
    subject: `[Studio] ${input.title}`.slice(0, 120),
    title: escapeHtml(input.title),
    intro: reason,
    body: paragraph(escapeHtml(input.body).replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br />")),
    cta: { label: "Open your dashboard", url: `${input.siteUrl}/contributor` },
    tag: "broadcast",
  })
}
