import type { Metadata } from "next"
import Link from "next/link"
import { BookOpen, Keyboard, Mail } from "lucide-react"
import { BODY_MIN_WORDS, EXCERPT_MAX, EXCERPT_MIN, TAGS_MAX, TITLE_MAX } from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "Guidelines and help",
  robots: { index: false, follow: false },
}

const SHORTCUTS = [
  { keys: "# then space", action: "Heading 2" },
  { keys: "## then space", action: "Heading 3" },
  { keys: "- then space", action: "Bulleted list" },
  { keys: "1. then space", action: "Numbered list" },
  { keys: "> then space", action: "Quote" },
  { keys: "---", action: "Divider" },
  { keys: "**text**", action: "Bold" },
  { keys: "*text*", action: "Italic" },
  { keys: "`text`", action: "Inline code" },
  { keys: "[text](url)", action: "Link" },
  { keys: "/", action: "Insert menu" },
  { keys: "?", action: "Keyboard shortcuts" },
]

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight">Guidelines and help</h1>
        <p className="mt-1 text-sm text-muted-foreground">Everything an editor will check before publishing your work.</p>
      </header>

      <section aria-labelledby="before-heading" className="studio-card p-4">
        <h2 id="before-heading" className="flex items-center gap-2 font-display text-sm font-semibold">
          <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" /> Before you submit
        </h2>
        <ul className="mt-2 grid gap-1.5 text-sm text-foreground/80">
          <li>Title between 20 and {TITLE_MAX} characters. Say what happened, not how you feel about it.</li>
          <li>Excerpt between {EXCERPT_MIN} and {EXCERPT_MAX} characters. It is the description readers see.</li>
          <li>At least {BODY_MIN_WORDS} words of your own writing. Quotes are fine, padding is not.</li>
          <li>Every image needs alt text and a credit. Upload images here; do not hotlink another site.</li>
          <li>News needs at least one https source. No more than two external links in the body.</li>
          <li>Up to {TAGS_MAX} tags. Use the series name first.</li>
          <li>Do not copy another outlet. The checks compare your draft against recent articles.</li>
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          The full public guidelines are at{" "}
          <Link href="/contributors/guidelines" className="underline underline-offset-2">
            /contributors/guidelines
          </Link>
          , and the studio itself is documented block by block in the{" "}
          <Link href="/contributors/handbook" className="underline underline-offset-2">
            writers&rsquo; handbook
          </Link>
          .
        </p>
      </section>

      <section aria-labelledby="keys-heading" className="studio-card p-4">
        <h2 id="keys-heading" className="flex items-center gap-2 font-display text-sm font-semibold">
          <Keyboard className="h-4 w-4 text-primary" aria-hidden="true" /> Shortcuts
        </h2>
        <dl className="mt-2 grid gap-1.5 text-sm sm:grid-cols-2">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.keys} className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-1">
              <dt>
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px]">{shortcut.keys}</kbd>
              </dt>
              <dd className="text-right text-xs text-muted-foreground">{shortcut.action}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="contact-heading" className="studio-card p-4">
        <h2 id="contact-heading" className="flex items-center gap-2 font-display text-sm font-semibold">
          <Mail className="h-4 w-4 text-primary" aria-hidden="true" /> Talk to an editor
        </h2>
        <p className="mt-1 text-sm text-foreground/80">
          Questions about a review note, a rejection, or the contributor program go to{" "}
          <a href="mailto:contributors@otakunaija.name.ng" className="text-primary underline underline-offset-2">
            contributors@otakunaija.name.ng
          </a>
          . Include the article title so we can find it.
        </p>
      </section>
    </div>
  )
}
