import type { Metadata } from "next"
import Link from "next/link"
import { PublicContributorChrome } from "@/components/contributors/public-chrome"
import { REVIEW_SLA_DAYS } from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "Writers' handbook",
  description:
    "How the OtakuNaija studio works: blocks, mentions, fact boxes, timelines, comparisons, spoilers, images, the link checker and what review expects.",
  alternates: { canonical: "/contributors/handbook" },
}

/**
 * The writers' handbook.
 *
 * Static prose on purpose: it is read before writing, so it must never depend on
 * a database, a session or a feature flag. Every claim here is something the
 * studio actually does, and the section order matches the order a writer meets
 * those things in the editor.
 */
export default function HandbookPage() {
  return (
    <PublicContributorChrome>
      <article className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">Writers&rsquo; handbook</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          The studio, block by block. Read{" "}
          <Link href="/contributors/guidelines" className="underline">
            the guidelines
          </Link>{" "}
          for what we publish; this page is about how to build the article once you know.
        </p>

        <div className="prose-anime mt-10">
          <h2>1. Start the article</h2>
          <p>
            <strong>New article</strong> in your dashboard opens the editor with a title, an excerpt, a category, tags
            and a cover image. Everything you type is saved as a draft automatically: the editor saves when you pause,
            and it tells you when a save has gone through. If someone else saves the same article while you are in it,
            you are warned rather than silently overwritten.
          </p>
          <p>
            The body starts at <strong>H2</strong>. Your title is the page&rsquo;s H1, so a heading inside the body that
            looks like a title is always a mistake: use H2 for sections and H3 for what sits under them.
          </p>

          <h2>2. The block palette</h2>
          <p>
            Type <kbd>/</kbd> on an empty line, or use the <strong>+</strong> in the toolbar. Type a few letters to
            filter. These are the names you will see, in the order the palette lists them:
          </p>
          <ul>
            <li>
              <strong>Paragraph</strong>, <strong>Heading</strong> (H2), <strong>Subheading</strong> (H3). The body
              starts at H2, because your title is the page&rsquo;s only H1.
            </li>
            <li>
              <strong>Bulleted list</strong> and <strong>Numbered list</strong>. A list inside a list works.
            </li>
            <li>
              <strong>Quote</strong> — someone else&rsquo;s words, with the source linked underneath.
            </li>
            <li>
              <strong>Callout</strong>, <strong>Warning callout</strong>, <strong>Tip callout</strong> — a short aside.
              Use them for &ldquo;where to watch&rdquo; or a correction, not for emphasis.
            </li>
            <li>
              <strong>Spoiler</strong> — collapsed until the reader opens it. Section 6 covers the rules.
            </li>
            <li>
              <strong>Image</strong> — opens the media library. Alt text is required; the editor will not insert an
              image without it.
            </li>
            <li>
              <strong>Table</strong> — for small sets of data. If you are comparing titles, use the comparison block
              instead; it is designed for it.
            </li>
            <li>
              <strong>Embed</strong> — YouTube and a few others, by URL. The reader gets a facade that only loads the
              player when it is clicked.
            </li>
            <li>
              <strong>Citation</strong> — the little marker that points at a source. <strong>Divider</strong> for a
              break between sections that a heading would overstate.
            </li>
            <li>
              <strong>Code block</strong> — only for guides where a command or a file name must be exact.
            </li>
            <li>
              <strong>Infobox</strong>, <strong>Timeline</strong>, <strong>Comparison</strong> — sections 3, 4 and 5.
            </li>
            <li>
              <strong>Mention an entity</strong> — section 7. The one block that connects an article to a topic page.
            </li>
          </ul>

          <h2>3. Infoboxes</h2>
          <p>
            An infobox is a small table of label and value: <em>Studio / Madhouse</em>, <em>Episodes / 28</em>. Twelve
            rows at most, because an infobox that needs more than twelve is a section, not a box.
          </p>
          <p>
            The same facts also live on the entity page. If you are writing about a title that already has a topic page,
            do not repeat its facts in an infobox: link the title (section 7) and the page shows them.
          </p>

          <h2>4. Timelines</h2>
          <p>
            A timeline is a dated list: a date, what happened, and an optional line of detail. Use a date the reader can
            check (a month, a season, a release date), keep entries in order, and keep them to twenty. If it is a
            chronology of one long-running series, twenty is a sign it should be a section with subheadings.
          </p>

          <h2>5. Comparisons</h2>
          <p>
            Two to four columns, each one a thing you are comparing, and rows for the criteria. Keep the cells short: a
            comparison is read at a glance or not at all. Every row must have a value for every column; the editor keeps
            them lined up for you, and the article will not save if they are not.
          </p>

          <h2>6. Spoilers</h2>
          <p>
            A spoiler hides its content until the reader chooses to open it. Use it around anything that would ruin the
            experience of the thing you are writing about, and label it with what it gives away (&ldquo;the ending&rdquo;,
            not &ldquo;spoiler&rdquo;). A spoiler inside a spoiler is allowed and looks different from its parent, so
            &ldquo;the ending&rdquo; can hold &ldquo;the very last scene&rdquo;.
          </p>
          <p>
            Do not put a spoiler inside the first two paragraphs, and never hide the sentence that says what the article
            is about.
          </p>

          <h2>7. Mentions: the part that makes an article part of the site</h2>
          <p>
            Type <kbd>@</kbd> or <kbd>[[</kbd> and start typing a name. The picker searches our own topic pages first.
            Choosing one inserts the name as a link to its topic page.
          </p>
          <ul>
            <li>
              <strong>Link the first mention only.</strong> The second mention of the same title in a paragraph is noise.
            </li>
            <li>
              <strong>If it is not in our list</strong>, an admin can search AniList from the picker and import the
              title. As a contributor you get <strong>Suggest new</strong>: it creates a pending topic that an editor
              approves. Until then the name shows as plain text, which is fine.
            </li>
            <li>
              <strong>The link is stored as an id, not a URL.</strong> That means renaming a topic never breaks an
              article, and a topic that is later hidden turns back into plain text rather than a dead link.
            </li>
            <li>
              <strong>The Checks panel suggests links</strong> when a name in your text matches a topic page you have not
              linked. One button links the first occurrence of each; nothing happens without you pressing it.
            </li>
          </ul>

          <h2>8. Images and alt text</h2>
          <p>
            Use the media library, not a hotlink. Every image needs alt text that describes what is in it; if the image
            is purely decorative, say so in the caption instead and keep the alt short. Cover images need alt text too,
            and the editor asks for a credit line when the image is not ours.
          </p>

          <h2>9. Links, and the checker</h2>
          <p>
            External links open in a new tab and carry <code>rel=&quot;nofollow ugc&quot;</code> automatically. Link the
            source of a claim rather than describing it. Before you submit, press <strong>Check links</strong> in the
            Checks panel: it fetches every external link in the article and tells you which ones are broken.
          </p>

          <h2>10. The Checks panel, and what actually blocks you</h2>
          <p>
            The panel groups findings into three: <strong>must fix</strong>, <strong>worth a look</strong> and{" "}
            <strong>nudges</strong>. Only the first group stops you submitting. It covers things like a missing excerpt,
            an image without alt text, a citation with no source, or a heading level that skips a step.
          </p>
          <p>
            Nudges are advice: a name you could link, the same entity mentioned twice in a paragraph, a very long
            paragraph. Read them, then decide. Nothing is published because a nudge was ignored.
          </p>

          <h2>11. Submitting for review</h2>
          <p>
            <strong>Submit for review</strong> sends the article to an editor. Your trust level sets how many you can
            have waiting at once and how many you can send per day; the dashboard shows both. Review usually takes about{" "}
            {REVIEW_SLA_DAYS} days. If an editor asks for changes, the article comes back with their note and you can
            resubmit it.
          </p>
          <p>
            Once it is published it is out of your hands: an editor can still fix a typo, and the article will tell you
            if it has been updated.
          </p>

          <h2>12. When something looks wrong</h2>
          <ul>
            <li>
              <strong>The editor will not save.</strong> Read the message under the title: it names the field. If it says
              the article changed elsewhere, reload and reapply your edit.
            </li>
            <li>
              <strong>A mention is plain text.</strong> The topic is pending or hidden. Ask an editor to approve it.
            </li>
            <li>
              <strong>A picture will not upload.</strong> Check the size and the format; the library takes JPEG, PNG,
              WebP and AVIF up to 10MB.
            </li>
            <li>
              <strong>You cannot submit.</strong> The dashboard says why: a waiting limit, a daily limit, or a required
              field on your profile.
            </li>
          </ul>
          <p>
            If none of that helps, message an editor from your dashboard rather than starting again in a second draft:
            two drafts of the same article is how work gets lost.
          </p>
        </div>
      </article>
    </PublicContributorChrome>
  )
}
