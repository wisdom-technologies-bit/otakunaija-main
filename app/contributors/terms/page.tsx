import type { Metadata } from "next"
import Link from "next/link"
import { PublicContributorChrome } from "@/components/contributors/contributor-chrome"
import {
  CONTRIBUTOR_TERMS_VERSION,
  HOLD_DAYS_PLACEHOLDER,
  MIN_PAYOUT_PLACEHOLDER,
  REVIEW_SLA_DAYS,
} from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "Contributor terms",
  description: "The agreement between you and OtakuNaija when you write for us.",
  alternates: { canonical: "/contributors/terms" },
}

export default function ContributorTermsPage() {
  return (
    <PublicContributorChrome>
      <article className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">Contributor terms</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Version {CONTRIBUTOR_TERMS_VERSION}. This is the version you accept when you sign in.
        </p>

        <div className="prose-anime mt-10">
          <h2>1. Who this is between</h2>
          <p>
            This is an agreement between you (the contributor) and OtakuNaija (the site). It covers the articles,
            reviews, guides and other content you submit. It is not a contract of employment, and nothing here makes
            you an employee, agent or representative of OtakuNaija.
          </p>

          <h2>2. You keep your work</h2>
          <p>
            You own the copyright in what you write. By submitting an article you grant OtakuNaija a non-exclusive,
            worldwide, royalty-free licence to publish it, edit it for style, length, accuracy or legal reasons,
            promote it (including on social media and in our newsletter) and keep it in our archive. You can publish
            the same piece elsewhere; the licence is not exclusive.
          </p>
          <p>
            We may add our own formatting, a cover image, tags and internal links. We will not change the substance of
            your argument without telling you.
          </p>

          <h2>3. It has to be yours and it has to be accurate</h2>
          <p>
            You confirm that the article is your own original work, that it does not copy anyone else&apos;s text, and
            that it does not infringe anyone&apos;s copyright, trademark or other rights. For news, you confirm that
            the facts are checked against the sources you list. You will not submit leaked, pirated or illegally
            obtained material, links to pirate streams, or content that defames a real person.
          </p>
          <p>
            If a third party makes a claim because of something you submitted, you agree to cooperate honestly in
            resolving it. Nothing in this section takes away rights you have under Nigerian law.
          </p>

          <h2>4. Review, editing and rejection</h2>
          <p>
            Every submission is read by a human editor, usually within {REVIEW_SLA_DAYS} days. We may request changes,
            publish with small edits, or reject it. When we reject an article we tell you why. We do not have to
            publish everything we receive, and publishing one article does not commit us to publishing another.
          </p>

          <h2>5. We can unpublish</h2>
          <p>
            We may unpublish an article at any time, for example if it turns out to be inaccurate, if it breaches these
            terms or the guidelines, or if we are legally required to. You may also ask us to unpublish your article at
            any time, and we will do so within a reasonable period. Unpublishing removes it from the public site; it may
            remain in internal archives and backups.
          </p>

          <h2>6. Earnings</h2>
          <p>
            OtakuNaija sets aside a share of its real advertising revenue each month as a contributor pool. Earnings
            are a share of that pool, calculated from verified unique views of your published articles. They are{" "}
            <strong>not guaranteed</strong>, they vary with the site&apos;s actual ad revenue, and in a month with no
            ad revenue they are zero. No amount per article, per view or per month is promised anywhere on this site.
          </p>
          <p>
            When the payment program opens, a payout is made only if the amount due is at least{" "}
            <code>{MIN_PAYOUT_PLACEHOLDER}</code> and after a holding period of{" "}
            <code>{HOLD_DAYS_PLACEHOLDER}</code>. Those numbers will be published before any payment is made. Payments
            are expected to be made through Airtm; the email address you give us for payouts is stored but is not
            verified yet, and giving it does not entitle you to a payment.
          </p>
          <p>
            We may correct, withhold or reverse earnings that came from fraudulent activity.
          </p>

          <h2>7. Fraud voids earnings</h2>
          <p>
            Views must come from real people reading the article. Buying traffic, using bots or click farms, viewing
            your own articles repeatedly, paying or rewarding people to click, or hiding views inside iframes or apps
            is fraud. If we find it, the affected earnings are void, and we may suspend or ban the account. We keep the
            underlying measurement data so a decision can be reviewed.
          </p>

          <h2>8. Your account</h2>
          <p>
            You are responsible for keeping access to your email address secure, because that is how you sign in. Tell
            us if you think someone else has access. We may suspend or ban an account that breaches these terms or the
            guidelines. If your account is banned, articles you already published may stay online, or we may unpublish
            them.
          </p>

          <h2>9. Taxes</h2>
          <p>
            You are responsible for your own taxes on anything you earn, including any filing or reporting required
            where you live. We do not provide tax advice.
          </p>

          <h2>10. Your data</h2>
          <p>
            To run the program we store your email address, your display name, your public profile details (bio,
            avatar, links), your submissions, and technical records needed to keep the account secure (sign-in times
            and a hash of the IP address you signed in from). We measure article views with a rotating, hashed
            identifier: we do not store your raw IP address or your raw browser user-agent.
          </p>
          <p>
            You can export your data and delete your account from your profile page. Deleting your account removes your
            personal details and your unpublished drafts. Articles that were already published stay online with the
            byline replaced by &ldquo;OtakuNaija Contributor&rdquo;, because other pages, feeds and search results
            point at them.
          </p>
          <p>
            This summary follows the Nigeria Data Protection Act 2023 in plain language. It is a description of what we
            do, not legal advice to you.
          </p>

          <h2>11. Changes to these terms</h2>
          <p>
            We may update these terms. The version number at the top changes, and you will be asked to accept the new
            version the next time you sign in. Articles published under an earlier version stay published unless you
            ask us to remove them.
          </p>

          <h2>12. Governing law</h2>
          <p>
            These terms are governed by the laws of <code>{"{{GOVERNING_LAW}}"}</code>, and disputes will be handled in{" "}
            <code>{"{{JURISDICTION}}"}</code>.
          </p>

          <h2>13. Contact</h2>
          <p>
            Questions about these terms: <a href="mailto:press@otakunaija.name.ng">press@otakunaija.name.ng</a>. See
            also the <Link href="/contributors/guidelines">guidelines</Link> and our{" "}
            <Link href="/privacy">privacy policy</Link>.
          </p>
        </div>
      </article>
    </PublicContributorChrome>
  )
}
