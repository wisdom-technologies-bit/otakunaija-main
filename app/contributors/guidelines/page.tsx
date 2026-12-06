import type { Metadata } from "next"
import Link from "next/link"
import { PublicContributorChrome } from "@/components/contributors/contributor-chrome"
import { REVIEW_SLA_DAYS } from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "Contributor guidelines",
  description: "What to write, what we do not publish, image rules, and how review works at OtakuNaija.",
  alternates: { canonical: "/contributors/guidelines" },
}

export default function ContributorGuidelinesPage() {
  return (
    <PublicContributorChrome>
      <article className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">Guidelines</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Short version: write something true, useful and yours, and credit where it came from.
        </p>

        <div className="prose-anime mt-10">
          <h2>What to write</h2>
          <ul>
            <li>
              <strong>News</strong>: a real anime or manga announcement, with a source link. Say what happened in the
              first two sentences.
            </li>
            <li>
              <strong>Reviews</strong>: what it is, who it is for, and whether it is worth the time. Spoilers need a
              warning above them.
            </li>
            <li>
              <strong>Guides</strong>: where to start, watch orders, explainers, &ldquo;if you liked X, watch Y&rdquo;.
            </li>
            <li>
              <strong>Analysis and opinion</strong>: an argument, backed by what happens in the work, not just a
              reaction.
            </li>
          </ul>
          <p>
            Write for a Nigerian reader who likes anime and has limited data. Short paragraphs, no 400-word intro, get
            to the point.
          </p>

          <h2>What we do not publish</h2>
          <ul>
            <li>Text copied from another site, or reworded sentence by sentence.</li>
            <li>Leaked or pirated material, and links to pirate streams or download sites.</li>
            <li>Hate speech, harassment, or claims about real people you cannot support.</li>
            <li>Spoilers without a warning.</li>
            <li>Bulk AI-generated text with no human edit. If you use AI to draft or translate, edit it properly and be ready to explain your sources.</li>
            <li>Unlabelled promotion, affiliate links or paid placement. Tell us before you write it, not after.</li>
            <li>Content that is mostly a list of links, or a single embedded video with two lines around it.</li>
          </ul>

          <h2>Sources</h2>
          <p>
            News needs at least one source link to the original announcement or report. Put the source in the sources
            field when you submit, not only in the body. If the source is in Japanese, say so and translate the key
            sentence.
          </p>

          <h2>Images</h2>
          <ul>
            <li>Upload images with the upload button. Do not paste image links from other sites; the editor blocks them.</li>
            <li>JPEG, PNG or WebP, up to 3 MB. Location data is stripped automatically.</li>
            <li>Every cover image needs a credit line, for example &ldquo;Art: Studio Name / Publisher&rdquo;.</li>
            <li>Do not use fan art without the artist&apos;s permission, and do not use scans of paid manga chapters.</li>
          </ul>

          <h2>How long review takes</h2>
          <p>
            Usually within {REVIEW_SLA_DAYS} days. A submission you have already sent is read-only while it waits, so
            an editor is always looking at the version you meant to send. If you need to change it, withdraw it and
            submit again.
          </p>

          <h2>How an article gets rejected</h2>
          <p>
            An editor reads the whole piece. If it does not meet these guidelines you get a rejection with a reason
            from a short list plus a sentence of explanation, and you can submit something else. A rejection is about
            the article, not about you.
          </p>

          <h2>House style, in five lines</h2>
          <ul>
            <li>Series titles in italics, episode numbers as &ldquo;Episode 4&rdquo;.</li>
            <li>Use the official romanisation of a name unless the fandom consistently uses another.</li>
            <li>No clickbait headlines. Say what happened.</li>
            <li>Numbers as digits: 3 seasons, 24 episodes.</li>
            <li>Link to our own coverage when we already covered the story.</li>
          </ul>
        </div>

        <p className="mt-10 text-sm">
          <Link href="/contributors/join" className="font-medium text-primary underline underline-offset-2">
            Start writing
          </Link>
        </p>
      </article>
    </PublicContributorChrome>
  )
}
