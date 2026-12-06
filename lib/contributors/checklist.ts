/**
 * The submit checklist. One function used by the editor UI (to enable or
 * disable the button) and by the server action (to refuse an invalid submit),
 * so the two can never disagree.
 */

import {
  BODY_MAX_EXTERNAL_LINKS,
  BODY_MIN_WORDS,
  COVER_CREDIT_MAX,
  EXCERPT_MAX,
  EXCERPT_MIN,
  TAGS_MAX,
} from "./constants"
import { countWords } from "./words"
import { scanContributorMarkdown } from "./markdown"

export type ChecklistInput = {
  title: string
  excerpt: string
  category: string
  tags: string[]
  coverImage: string
  coverCredit: string
  contentMd: string
  sources: { url: string; label: string }[]
  /** "News" needs a source link. */
  categoryIsNews: boolean
  siteHost?: string
  /** Our image hosts, computed on the server and passed down. */
  imageHosts?: string[]
}

export type ChecklistItem = {
  code: string
  label: string
  ok: boolean
  required: boolean
  hint?: string
}

export type ChecklistResult = { items: ChecklistItem[]; canSubmit: boolean; wordCount: number }

export function buildChecklist(input: ChecklistInput): ChecklistResult {
  const wordCount = countWords(input.contentMd)
  const scan = scanContributorMarkdown(input.contentMd, {
    siteHost: input.siteHost,
    imageHosts: input.imageHosts,
  })
  const excerptLength = input.excerpt.trim().length
  const hasSource = input.sources.some((source) => /^https?:\/\/\S+$/i.test(source.url.trim()))

  const items: ChecklistItem[] = [
    {
      code: "title",
      label: "A title",
      ok: input.title.trim().length >= 8,
      required: true,
      hint: "At least 8 characters. Say what happened.",
    },
    {
      code: "words",
      label: `At least ${BODY_MIN_WORDS} words`,
      ok: wordCount >= BODY_MIN_WORDS,
      required: true,
      hint: `${wordCount} so far`,
    },
    {
      code: "excerpt",
      label: `Excerpt between ${EXCERPT_MIN} and ${EXCERPT_MAX} characters`,
      ok: excerptLength >= EXCERPT_MIN && excerptLength <= EXCERPT_MAX,
      required: true,
      hint: `${excerptLength} characters`,
    },
    {
      code: "category",
      label: "A category",
      ok: input.category.trim().length > 0,
      required: true,
    },
    {
      code: "cover",
      label: "A cover image",
      ok: input.coverImage.trim().length > 0,
      required: true,
      hint: "Upload it with the button, do not paste a link.",
    },
    {
      code: "credit",
      label: "A cover credit line",
      ok: input.coverCredit.trim().length > 0 && input.coverCredit.length <= COVER_CREDIT_MAX,
      required: true,
      hint: "For example: Art: Studio Name / Publisher",
    },
    {
      code: "sources",
      label: input.categoryIsNews ? "At least one source link (required for news)" : "A source link (recommended)",
      ok: hasSource,
      required: input.categoryIsNews,
      hint: "Paste the original announcement or report.",
    },
    {
      code: "tags",
      label: `No more than ${TAGS_MAX} tags`,
      ok: input.tags.length <= TAGS_MAX,
      required: true,
    },
    {
      code: "external_links",
      label: `No more than ${BODY_MAX_EXTERNAL_LINKS} external links in the body`,
      ok: scan.externalLinks.length <= BODY_MAX_EXTERNAL_LINKS,
      required: true,
      hint: `${scan.externalLinks.length} found`,
    },
    {
      code: "safe_links",
      label: "No javascript: or data: links",
      ok: scan.unsafeLinks.length === 0,
      required: true,
      hint: scan.unsafeLinks.length ? scan.unsafeLinks[0] : undefined,
    },
    {
      code: "images",
      label: "Images uploaded to OtakuNaija only",
      ok: scan.hotlinkedImages.length === 0,
      required: true,
      hint: scan.hotlinkedImages.length
        ? `Paste-free: upload ${scan.hotlinkedImages[0]} with the image button`
        : undefined,
    },
  ]

  return {
    items,
    canSubmit: items.every((item) => !item.required || item.ok),
    wordCount,
  }
}

/** Short human labels for the items that failed, for a server-side error message. */
export function failedItemLabels(result: ChecklistResult): string[] {
  return result.items.filter((item) => item.required && !item.ok).map((item) => item.label)
}
