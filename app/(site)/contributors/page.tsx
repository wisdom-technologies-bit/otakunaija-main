import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, Check, X } from "lucide-react"
import { PublicContributorChrome } from "@/components/contributors/public-chrome"
import { REVIEW_SLA_DAYS } from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "Write for OtakuNaija",
  description:
    "Write anime news, reviews, guides and analysis for OtakuNaija. Open to anyone in Nigeria and beyond. Share in a monthly pool built from real ad revenue.",
  alternates: { canonical: "/contributors" },
}

const STEPS = [
  {
    title: "Sign up with your email",
    body: "No password. We send you a link that signs you in. One click and you are in.",
  },
  {
    title: "Write and submit",
    body: "Use the editor on your phone. Add a cover image and a source for news. Our checklist tells you what is missing before you submit.",
  },
  {
    title: "An editor reviews it",
    body: `A human reads it, usually within ${REVIEW_SLA_DAYS} days. If it needs changes, we tell you exactly what. If it is ready, we publish it under your name.`,
  },
]

const PUBLISH = [
  "Original anime and manga news, with a source",
  "Reviews of series, films and seasons",
  "Guides: where to start, watch orders, explainers",
  "Analysis and opinion with a clear argument",
]

const REJECT = [
  "Text copied from another site, or lightly reworded",
  "Links to pirate streams or leaked material",
  "Hate speech, harassment or defamation",
  "Unlabelled promotion or paid placement",
  "Bulk AI text with no human editing",
]

const FAQ = [
  {
    q: "Do I need experience?",
    a: "No. If you can write a clear paragraph about an anime you care about, you can start. The checklist and the editor note are there to help you improve.",
  },
  {
    q: "How does the money work?",
    a: "Each month, 40% of the ad revenue the site actually earned is set aside as a contributor pool. That pool is shared between contributors in proportion to their verified unique views that month. It depends on real ad revenue, so it is not guaranteed and it can be zero in a bad month.",
  },
  {
    q: "When do payments start?",
    a: "Payments are not open yet. We are building the view tracking and the review process first, so that when the pool opens there is real history to pay from. Nothing on this page is a promise of an amount.",
  },
  {
    q: "What counts as a view?",
    a: "A real person who has the article open and visible for at least ten seconds and has scrolled or tapped. Bots, our own contributors' visits and repeat visits from the same device on the same day do not count.",
  },
  {
    q: "Who owns my article?",
    a: "You do. You give us permission to publish, edit for style or legal reasons, promote and archive it. You can ask us to unpublish it at any time.",
  },
  {
    q: "Can I write in Pidgin or another language?",
    a: "Yes. Write in the voice that fits the story. We edit for clarity, not to flatten how you sound.",
  },
]

export default function ContributorsLandingPage() {
  return (
    <PublicContributorChrome>
      <section className="border-b border-border bg-gradient-to-b from-primary/10 via-background to-background">
        <div className="mx-auto max-w-5xl px-4 py-14 md:px-6 md:py-20">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributor program</p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-tight tracking-tight md:text-5xl">
            Write about anime. Get read. Share in what the site earns.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-foreground/80 md:text-lg">
            OtakuNaija is open to writers. Sign up with your email, publish under your own byline, and build a page
            that shows everything you have written. When the earnings pool opens, your verified views are the record
            it pays from.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/contributors/join"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              Start writing <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/contributors/guidelines"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-5 py-3 text-sm font-semibold text-foreground/80 hover:bg-card"
            >
              Read the guidelines
            </Link>
            <Link
              href="/contributors/handbook"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-5 py-3 text-sm font-semibold text-foreground/80 hover:bg-card"
            >
              Writers&rsquo; handbook
            </Link>
          </div>
          <p className="mt-4 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            Earnings depend on the site&apos;s real ad revenue and are not guaranteed. You are not employed by
            OtakuNaija, and no amount is promised anywhere on this page.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-12 md:px-6 md:py-16">
        <h2 className="font-display text-2xl font-bold md:text-3xl">How it works</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-xl border border-border bg-card p-5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                {index + 1}
              </span>
              <h3 className="mt-3 font-display text-base font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-foreground/75">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y border-border bg-card/40">
        <div className="mx-auto max-w-5xl px-4 py-12 md:px-6 md:py-16">
          <h2 className="font-display text-2xl font-bold md:text-3xl">The monthly pool, in plain words</h2>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <div className="space-y-4 text-sm leading-relaxed text-foreground/80">
              <p>
                Every month we add up the money the site actually earned from advertising. 40% of that is set aside
                as a pool for the people who wrote the articles.
              </p>
              <p>
                Your share of the pool is your verified unique views divided by everyone&apos;s verified unique views
                that month. More real readers on your work means a bigger share of the same pool. It does not mean a
                fixed amount per view.
              </p>
              <p>
                Because it is a share of real revenue, it moves with the site: a strong month pays more, a weak month
                pays less, and a month with no ad revenue pays nothing. We will publish the numbers when the pool
                opens. Until then, treat earnings as a possibility, not a salary.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background p-5">
              <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
                What we will never do
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-foreground/75">
                <li>Promise you a amount per article or per view.</li>
                <li>Pay for views we know are fake, bought or automated.</li>
                <li>Change the split quietly. The terms page carries a version number.</li>
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                Payments are not open yet. Phase 2 defines the minimum payout and holding period; the terms page
                carries those as placeholders until they are set.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-12 md:px-6 md:py-16">
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <h2 className="font-display text-xl font-bold md:text-2xl">What we publish</h2>
            <ul className="mt-4 space-y-2.5">
              {PUBLISH.map((item) => (
                <li key={item} className="flex gap-2.5 text-sm leading-relaxed text-foreground/80">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-display text-xl font-bold md:text-2xl">What we reject</h2>
            <ul className="mt-4 space-y-2.5">
              {REJECT.map((item) => (
                <li key={item} className="flex gap-2.5 text-sm leading-relaxed text-foreground/80">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="border-t border-border bg-card/40">
        <div className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16">
          <h2 className="font-display text-2xl font-bold md:text-3xl">Questions</h2>
          <dl className="mt-6 divide-y divide-border rounded-xl border border-border bg-background">
            {FAQ.map((item) => (
              <div key={item.q} className="p-5">
                <dt className="font-display text-sm font-semibold text-foreground">{item.q}</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-foreground/75">{item.a}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-8">
            <Link
              href="/contributors/join"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Start writing <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
    </PublicContributorChrome>
  )
}
