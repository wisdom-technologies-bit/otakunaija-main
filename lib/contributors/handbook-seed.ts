/**
 * The writers' handbook, as data.
 *
 * Until prompt 54 the handbook was JSX in
 * `app/(site)/contributors/handbook/page.tsx`: nobody but a developer could
 * change a word of the only document that tells a writer how the studio works.
 * It is now rows in `handbook_pages`, edited at `/admin/studio/handbook`.
 *
 * This file is the SEED. It is the exact prose that shipped, converted to the
 * same ProseMirror schema the article editor uses, so a handbook page renders
 * through `StudioRenderer` and can carry a callout or a list exactly like an
 * article. `ensureHandbookSeeded()` inserts any page whose slug is missing and
 * never touches a page an editor has changed, so seeding twice loses nothing.
 *
 * The seed is deliberately written in a tiny block syntax rather than raw
 * ProseMirror JSON: 12 pages of hand-written `{type:"text",marks:[...]}` is
 * unreadable and unmaintainable, and a converter is ten lines. `toDoc` is
 * exported so the test can assert the shape.
 */

import { REVIEW_SLA_DAYS } from "./constants"

export type SeedInline = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string }

export type SeedBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }

export type SeedPage = {
  slug: string
  title: string
  sortOrder: number
  blocks: SeedBlock[]
}

/**
 * A deliberately small inline parser: **bold**, *italic*, `code` and
 * [label](href). That is every mark the handbook needs, and anything it does
 * not understand stays literal text rather than disappearing.
 */
export function parseInline(input: string): SeedInline[] {
  const out: SeedInline[] = []
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/
  for (const part of input.split(pattern)) {
    if (!part) continue
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push({ text: part.slice(2, -2), bold: true })
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push({ text: part.slice(1, -1), code: true })
    } else if (part.startsWith("[") && part.includes("](")) {
      const close = part.indexOf("](")
      const label = part.slice(1, close)
      const href = part.slice(close + 2, -1)
      out.push({ text: label, href })
    } else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      out.push({ text: part.slice(1, -1), italic: true })
    } else {
      out.push({ text: part })
    }
  }
  return out
}

function inlineNodes(text: string) {
  return parseInline(text).map((piece) => {
    const marks: { type: string; attrs?: Record<string, unknown> }[] = []
    if (piece.bold) marks.push({ type: "bold" })
    if (piece.italic) marks.push({ type: "italic" })
    if (piece.code) marks.push({ type: "code" })
    if (piece.href) marks.push({ type: "link", attrs: { href: piece.href } })
    return {
      type: "text",
      text: piece.text,
      ...(marks.length > 0 ? { marks } : {}),
    }
  })
}

/** Seed blocks -> a canonical ProseMirror document. */
export function toDoc(blocks: SeedBlock[]): { type: "doc"; content: unknown[] } {
  const content = blocks.map((block) => {
    if (block.kind === "heading") {
      return { type: "heading", attrs: { level: 2 }, content: inlineNodes(block.text) }
    }
    if (block.kind === "list") {
      return {
        type: "bulletList",
        content: block.items.map((item) => ({
          type: "listItem",
          content: [{ type: "paragraph", content: inlineNodes(item) }],
        })),
      }
    }
    return { type: "paragraph", content: inlineNodes(block.text) }
  })
  return { type: "doc", content }
}

/**
 * The twelve sections, in the order a writer meets them. The text is the prose
 * that shipped in REPORT-53 section 6.1, unchanged in meaning.
 */
export const HANDBOOK_SEED: SeedPage[] = [
  {
    slug: "start-the-article",
    title: "1. Start the article",
    sortOrder: 10,
    blocks: [
      {
        kind: "paragraph",
        text:
          "**New article** in your dashboard opens the editor with a title, an excerpt, a category, tags and a cover image. Everything you type is saved as a draft automatically: the editor saves when you pause, and it tells you when a save has gone through. If someone else saves the same article while you are in it, you are warned rather than silently overwritten.",
      },
      {
        kind: "paragraph",
        text:
          "The body starts at **H2**. Your title is the page's H1, so a heading inside the body that looks like a title is always a mistake: use H2 for sections and H3 for what sits under them.",
      },
    ],
  },
  {
    slug: "the-block-palette",
    title: "2. The block palette",
    sortOrder: 20,
    blocks: [
      {
        kind: "paragraph",
        text:
          "Type `/` on an empty line, or use the **+** in the toolbar. Type a few letters to filter. These are the names you will see, in the order the palette lists them:",
      },
      {
        kind: "list",
        items: [
          "**Paragraph**, **Heading** (H2), **Subheading** (H3). The body starts at H2, because your title is the page's only H1.",
          "**Bulleted list** and **Numbered list**. A list inside a list works.",
          "**Quote** — someone else's words, with the source linked underneath.",
          "**Callout**, **Warning callout**, **Tip callout** — a short aside. Use them for \"where to watch\" or a correction, not for emphasis.",
          "**Spoiler** — collapsed until the reader opens it. Section 6 covers the rules.",
          "**Image** — opens the media library. Alt text is required; the editor will not insert an image without it.",
          "**Table** — for small sets of data. If you are comparing titles, use the comparison block instead; it is designed for it.",
          "**Embed** — YouTube and a few others, by URL. The reader gets a facade that only loads the player when it is clicked.",
          "**Citation** — the little marker that points at a source. **Divider** for a break between sections that a heading would overstate.",
          "**Code block** — only for guides where a command or a file name must be exact.",
          "**Infobox**, **Timeline**, **Comparison** — sections 3, 4 and 5.",
          "**Before/after slider** — two pictures of the same frame with a divider the reader drags. Use it for a TV broadcast against a Blu-ray, or a remaster against the original. Both pictures need alt text and a credit; the divider works with a mouse, a finger and the arrow keys.",
          "**Sortable table** — the table block with sorting turned on. The reader can re-sort by any column, and the table is still a plain, scrollable table when scripts are off.",
          "**Reading (ruby)** — small reading text above a word, for Japanese names and titles: 東京 shows とうきょう above it. Select the word, then pick Reading (ruby) from the toolbar.",
          "**Mention an entity** — section 7. The one block that connects an article to a topic page.",
        ],
      },
    ],
  },
  {
    slug: "infoboxes",
    title: "3. Infoboxes",
    sortOrder: 30,
    blocks: [
      {
        kind: "paragraph",
        text:
          "An infobox is a small table of label and value: *Studio / Madhouse*, *Episodes / 28*. Twelve rows at most, because an infobox that needs more than twelve is a section, not a box.",
      },
      {
        kind: "paragraph",
        text:
          "The same facts also live on the entity page. If you are writing about a title that already has a topic page, do not repeat its facts in an infobox: link the title (section 7) and the page shows them.",
      },
    ],
  },
  {
    slug: "timelines",
    title: "4. Timelines",
    sortOrder: 40,
    blocks: [
      {
        kind: "paragraph",
        text:
          "A timeline is a dated list: a date, what happened, and an optional line of detail. Use a date the reader can check (a month, a season, a release date), keep entries in order, and keep them to twenty. If it is a chronology of one long-running series, twenty is a sign it should be a section with subheadings.",
      },
    ],
  },
  {
    slug: "comparisons",
    title: "5. Comparisons",
    sortOrder: 50,
    blocks: [
      {
        kind: "paragraph",
        text:
          "Two to four columns, each one a thing you are comparing, and rows for the criteria. Keep the cells short: a comparison is read at a glance or not at all. Every row must have a value for every column; the editor keeps them lined up for you, and the article will not save if they are not.",
      },
    ],
  },
  {
    slug: "spoilers",
    title: "6. Spoilers",
    sortOrder: 60,
    blocks: [
      {
        kind: "paragraph",
        text:
          "A spoiler hides its content until the reader chooses to open it. Use it around anything that would ruin the experience of the thing you are writing about, and label it with what it gives away (\"the ending\", not \"spoiler\"). A spoiler inside a spoiler is allowed and looks different from its parent, so \"the ending\" can hold \"the very last scene\".",
      },
      {
        kind: "paragraph",
        text:
          "Do not put a spoiler inside the first two paragraphs, and never hide the sentence that says what the article is about.",
      },
    ],
  },
  {
    slug: "mentions",
    title: "7. Mentions: the part that makes an article part of the site",
    sortOrder: 70,
    blocks: [
      {
        kind: "paragraph",
        text:
          "Type `@` or `[[` and start typing a name. The picker searches our own topic pages first. Choosing one inserts the name as a link to its topic page.",
      },
      {
        kind: "list",
        items: [
          "**Link the first mention only.** The second mention of the same title in a paragraph is noise.",
          "**If it is not in our list**, an admin can search AniList from the picker and import the title. As a contributor you get **Suggest new**: it creates a pending topic that an editor approves. Until then the name shows as plain text, which is fine.",
          "**The link is stored as an id, not a URL.** That means renaming a topic never breaks an article, and a topic that is later hidden turns back into plain text rather than a dead link.",
          "**The Checks panel suggests links** when a name in your text matches a topic page you have not linked. One button links the first occurrence of each; nothing happens without you pressing it.",
        ],
      },
    ],
  },
  {
    slug: "images-and-alt-text",
    title: "8. Images and alt text",
    sortOrder: 80,
    blocks: [
      {
        kind: "paragraph",
        text:
          "Use the media library, not a hotlink. Every image needs alt text that describes what is in it; if the image is purely decorative, say so in the caption instead and keep the alt short. Cover images need alt text too, and the editor asks for a credit line when the image is not ours.",
      },
    ],
  },
  {
    slug: "links-and-the-checker",
    title: "9. Links, and the checker",
    sortOrder: 90,
    blocks: [
      {
        kind: "paragraph",
        text:
          "External links open in a new tab and carry `rel=\"nofollow ugc\"` automatically. Link the source of a claim rather than describing it. Before you submit, press **Check links** in the Checks panel: it fetches every external link in the article and tells you which ones are broken.",
      },
    ],
  },
  {
    slug: "the-checks-panel",
    title: "10. The Checks panel, and what actually blocks you",
    sortOrder: 100,
    blocks: [
      {
        kind: "paragraph",
        text:
          "The panel groups findings into three: **must fix**, **worth a look** and **nudges**. Only the first group stops you submitting. It covers things like a missing excerpt, an image without alt text, a citation with no source, or a heading level that skips a step.",
      },
      {
        kind: "paragraph",
        text:
          "Nudges are advice: a name you could link, the same entity mentioned twice in a paragraph, a very long paragraph. Read them, then decide. Nothing is published because a nudge was ignored.",
      },
    ],
  },
  {
    slug: "submitting-for-review",
    title: "11. Submitting for review",
    sortOrder: 110,
    blocks: [
      {
        kind: "paragraph",
        text: `**Submit for review** sends the article to an editor. Your trust level sets how many you can have waiting at once and how many you can send per day; the dashboard shows both. Review usually takes about ${REVIEW_SLA_DAYS} days. If an editor asks for changes, the article comes back with their note and you can resubmit it.`,
      },
      {
        kind: "paragraph",
        text:
          "Once it is published it is out of your hands: an editor can still fix a typo, and the article will tell you if it has been updated.",
      },
    ],
  },
  {
    slug: "when-something-looks-wrong",
    title: "12. When something looks wrong",
    sortOrder: 120,
    blocks: [
      {
        kind: "list",
        items: [
          "**The editor will not save.** Read the message under the title: it names the field. If it says the article changed elsewhere, reload and reapply your edit.",
          "**A mention is plain text.** The topic is pending or hidden. Ask an editor to approve it.",
          "**A picture will not upload.** Check the size and the format; the library takes JPEG, PNG, WebP and AVIF up to 10MB.",
          "**You cannot submit.** The dashboard says why: a waiting limit, a daily limit, or a required field on your profile.",
        ],
      },
      {
        kind: "paragraph",
        text:
          "If none of that helps, message an editor from your dashboard rather than starting again in a second draft: two drafts of the same article is how work gets lost.",
      },
    ],
  },
]
