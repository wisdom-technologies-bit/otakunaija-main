/**
 * Pre-publish guardrails.
 *
 * Every rule is a pure function `(doc, meta) => Finding[]`. The same rules run
 * in the Checks tab (continuously) and again on the server at submit/publish,
 * where the client result is ignored.
 *
 * Severity:
 *   block - a contributor cannot submit until it is fixed. An admin sees the
 *           same finding as a warning and can override it with a reason, which
 *           is recorded in contributor_submission_events.
 *   warn  - shown, never blocks.
 *   info  - a nudge.
 *
 * Stage 2 hooks (deliberately not built now): a broken-link validator (needs a
 * server-side fetcher), an SEO/social preview simulator beyond the basic card,
 * and slug redirect management. Each would be another rule module registered in
 * `CHECKS` with the same Finding shape; nothing else has to change.
 */

import { ALLOWED_IMAGE_HOSTS } from "../schema"
import { mentionFindings, type EntityTerm } from "./mentions"
import { isAllowedImageSrc } from "../validate"

export type Severity = "block" | "warn" | "info"

export type Finding = {
  id: string
  severity: Severity
  message: string
  /** Document path of the node to scroll to, when there is one. */
  locate?: number
}

export type CheckMeta = {
  title: string
  excerpt: string
  category: string
  tags: string[]
  coverImage: string
  coverAlt?: string
  coverCredit?: string
  sources: { url: string; label: string }[]
  role: "contributor" | "admin"
  /** Active entities, so plain-text names can be offered as links (3.3). */
  knownEntities?: EntityTerm[]
  /** Status of the entities this document mentions. */
  entityStatusById?: Record<number, string>
}

type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
  text?: string
}

type Walked = {
  node: JsonNode
  /** Flat index in document order (used for stable keys). */
  index: number
  /**
   * Index of the TOP-LEVEL block this node belongs to. The editor's locate
   * action scrolls to a top-level block, so a nested image must report the
   * block that contains it, not its own flat position.
   */
  block: number
}

function walk(doc: JsonNode): Walked[] {
  const out: Walked[] = []
  const visit = (node: JsonNode, block: number) => {
    out.push({ node, index: out.length, block })
    node.content?.forEach((child) => visit(child, block))
  }
  doc.content?.forEach((node, index) => visit(node, index))
  return out
}

function textOf(node: JsonNode): string {
  if (node.type === "text") return node.text ?? ""
  return (node.content ?? []).map(textOf).join(" ")
}

export function docText(doc: JsonNode): string {
  return (doc.content ?? []).map(textOf).join("\n\n")
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}

/** Flesch reading ease. Higher is easier; 60+ is plain English. */
export function fleschReadingEase(text: string): number {
  const sentences = text.split(/[.!?]+/).filter((part) => part.trim().length > 0)
  const wordList = words(text)
  if (sentences.length === 0 || wordList.length === 0) return 100
  const syllables = wordList.reduce((total, word) => total + countSyllables(word), 0)
  return 206.835 - 1.015 * (wordList.length / sentences.length) - 84.6 * (syllables / wordList.length)
}

function countSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, "")
  if (cleaned.length <= 3) return 1
  const groups = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").match(/[aeiouy]{1,2}/g)
  return Math.max(1, groups?.length ?? 1)
}

const FILLER = /\b(very|really|actually|basically|just|simply|quite|literally|honestly|in order to|it is important to note)\b/gi

function allCapsRatio(text: string): number {
  const letters = text.replace(/[^A-Za-z]/g, "")
  if (letters.length < 40) return 0
  const upper = letters.replace(/[^A-Z]/g, "").length
  return upper / letters.length
}

function externalLinks(doc: JsonNode): { href: string; index: number }[] {
  const out: { href: string; index: number }[] = []
  walk(doc).forEach(({ node, index }) => {
    for (const mark of node.marks ?? []) {
      if (mark.type === "link") {
        const href = String(mark.attrs?.href ?? "")
        if (/^https?:\/\//i.test(href) && !href.includes("otakunaija.name.ng")) out.push({ href, index })
      }
    }
  })
  return out
}

const hasScheme = (url: string) => /^https:\/\//i.test(url)

/** All the rules. Order is the order they appear in the panel. */
export const CHECKS: ((doc: JsonNode, meta: CheckMeta) => Finding[])[] = [
  // --- metadata ---------------------------------------------------------
  (_doc, meta) => {
    const findings: Finding[] = []
    const title = meta.title.trim()
    if (title.length < 20 || title.length > 110) {
      findings.push({
        id: "title-length",
        severity: "block",
        message: `Title is ${title.length} characters. Aim for 20-110 so it fits search results.`,
      })
    }
    const excerpt = meta.excerpt.trim()
    if (excerpt.length < 120 || excerpt.length > 200) {
      findings.push({
        id: "excerpt-length",
        severity: "block",
        message: `Excerpt is ${excerpt.length} characters. Aim for 120-200.`,
      })
    }
    if (!meta.category) {
      findings.push({ id: "category", severity: "block", message: "Pick a category before submitting." })
    }
    // Tags are how readers find the article again; no tags is a warning, never
    // a blocker (Prompt 52, 1.5).
    if (meta.tags.length === 0) {
      findings.push({
        id: "tags-missing",
        severity: "warn",
        message: "Add up to 5 tags so readers browsing the site can find this.",
      })
    } else if (meta.tags.length > 5) {
      findings.push({
        id: "tags-too-many",
        severity: "warn",
        message: `${meta.tags.length} tags. Five is the maximum that fits the article header.`,
      })
    }
    if (!meta.coverImage) {
      findings.push({ id: "cover-missing", severity: "block", message: "Add a cover image." })
    } else {
      if (!isAllowedImageSrc(meta.coverImage)) {
        findings.push({
          id: "cover-host",
          severity: "block",
          message: `The cover image must be uploaded to OtakuNaija (${ALLOWED_IMAGE_HOSTS.join(", ")}).`,
        })
      }
      if (!meta.coverAlt?.trim()) {
        findings.push({ id: "cover-alt", severity: "block", message: "Add alt text to the cover image." })
      }
      if (!meta.coverCredit?.trim()) {
        findings.push({ id: "cover-credit", severity: "block", message: "Credit the cover image owner." })
      }
    }
    return findings
  },

  // --- length and body --------------------------------------------------
  (doc) => {
    const text = docText(doc)
    const wordCount = words(text).length
    if (wordCount < 300) {
      return [
        {
          id: "min-words",
          severity: "block",
          message: `The article is ${wordCount} words. The minimum is 300.`,
        },
      ]
    }
    return []
  },

  // --- images -----------------------------------------------------------
  (doc) => {
    const findings: Finding[] = []
    walk(doc).forEach(({ node, block }) => {
      if (node.type !== "image") return
      const src = String(node.attrs?.src ?? "")
      if (!isAllowedImageSrc(src)) {
        findings.push({
          id: "image-host",
          severity: "block",
          message: `Image host is not allowed: ${src.slice(0, 60)}`,
          locate: block,
        })
      }
      if (!String(node.attrs?.alt ?? "").trim()) {
        findings.push({ id: "image-alt", severity: "block", message: "Every image needs alt text.", locate: block })
      }
      if (!String(node.attrs?.credit ?? "").trim()) {
        findings.push({ id: "image-credit", severity: "block", message: "Every image needs a credit.", locate: block })
      }
    })
    return findings
  },

  // --- headings ---------------------------------------------------------
  (doc) => {
    const findings: Finding[] = []
    const headings = walk(doc).filter(({ node }) => node.type === "heading")
    let previousLevel = 1
    const seen = new Map<string, number>()

    headings.forEach(({ node, block }) => {
      const text = textOf(node).trim()
      const level = Number(node.attrs?.level ?? 2)
      if (!text) {
        findings.push({ id: "heading-empty", severity: "block", message: "A heading is empty.", locate: block })
      }
      if (level > previousLevel + 1) {
        findings.push({
          id: "heading-skip",
          severity: "block",
          message: `Heading "${text}" jumps from h${previousLevel} to h${level}.`,
          locate: block,
        })
      }
      previousLevel = level
      const key = text.toLowerCase()
      if (key) {
        const count = (seen.get(key) ?? 0) + 1
        seen.set(key, count)
        if (count === 2) {
          findings.push({
            id: "heading-duplicate",
            severity: "warn",
            message: `The heading "${text}" appears more than once.`,
            locate: block,
          })
        }
      }
    })
    return findings
  },

  // --- caps and links ---------------------------------------------------
  (doc, meta) => {
    const findings: Finding[] = []
    const text = docText(doc)
    const ratio = allCapsRatio(text)
    if (ratio > 0.3) {
      findings.push({ id: "all-caps", severity: "block", message: "More than 30% of the text is in capitals." })
    }
    const links = externalLinks(doc)
    const hasSources = meta.sources.filter((source) => hasScheme(source.url)).length > 0
    if (links.length > 2 && !hasSources) {
      findings.push({
        id: "external-links",
        severity: "block",
        message: `${links.length} external links in the body. Add a sources list or cut it to two.`,
      })
    }
    return findings
  },

  // --- sources and citations -------------------------------------------
  (doc, meta) => {
    const findings: Finding[] = []
    if (meta.category === "News") {
      const hasSource = meta.sources.some((source) => hasScheme(source.url))
      if (!hasSource) {
        findings.push({
          id: "news-source",
          severity: "block",
          message: "News articles need at least one https source.",
        })
      }
    }

    const markers = walk(doc).filter(({ node }) => node.type === "citation")
    const list = walk(doc).find(({ node }) => node.type === "citationsList")
    const items = Array.isArray(list?.node.attrs?.items) ? (list?.node.attrs?.items as unknown[]) : []
    if (markers.length !== items.length) {
      findings.push({
        id: "citations-mismatch",
        severity: "block",
        message: `${markers.length} citation markers but ${items.length} entries in the sources list.`,
        locate: markers[markers.length - 1]?.block,
      })
    }
    return findings
  },

  // --- readability (warnings) ------------------------------------------
  (doc, meta) => {
    const findings: Finding[] = []
    const text = docText(doc)
    if (words(text).length < 80) return findings

    const ease = fleschReadingEase(text)
    if (ease < 45) {
      findings.push({
        id: "readability",
        severity: "warn",
        message: `Flesch reading ease is ${Math.round(ease)} (60+ is plain English). Shorten sentences.`,
      })
    }

    const longSentences = text
      .split(/[.!?]+/)
      .map((sentence) => words(sentence).length)
      .filter((length) => length > 35)
    if (longSentences.length > 0) {
      findings.push({
        id: "sentence-length",
        severity: "warn",
        message: `${longSentences.length} sentence(s) are longer than 35 words.`,
      })
    }

    walk(doc).forEach(({ node, block }) => {
      if (node.type !== "paragraph") return
      const paragraphWords = words(textOf(node)).length
      if (paragraphWords > 120) {
        findings.push({
          id: "paragraph-length",
          severity: "warn",
          message: `A paragraph is ${paragraphWords} words. Break it up.`,
          locate: block,
        })
      }
    })

    const filler = text.match(FILLER)
    if (filler && filler.length > 6) {
      findings.push({
        id: "filler",
        severity: "warn",
        message: `${filler.length} filler words ("very", "really", "just"...). Tighten it.`,
      })
    }

    if (/\b(was|were|is|are|been|being)\s+\w+(ed|en)\b/i.test(text)) {
      findings.push({
        id: "passive",
        severity: "info",
        message: "Possible passive voice. Fine in moderation.",
      })
    }

    const titleWords = new Set(words(meta.title.toLowerCase()).filter((word) => word.length > 4))
    const excerptWords = new Set(words(meta.excerpt.toLowerCase()))
    if (titleWords.size > 0 && ![...titleWords].some((word) => excerptWords.has(word))) {
      findings.push({
        id: "excerpt-overlap",
        severity: "warn",
        message: "The excerpt does not mention any word from the title.",
      })
    }

    if (meta.excerpt.length > 0 && (meta.excerpt.length < 70 || meta.excerpt.length > 160)) {
      findings.push({
        id: "meta-description",
        severity: "warn",
        message: `A search-result description is best at 70-160 characters (yours is ${meta.excerpt.length}).`,
      })
    }

    return findings
  },
]

export type CheckReport = {
  findings: Finding[]
  blocking: Finding[]
  warnings: Finding[]
  canSubmit: boolean
}

/**
 * Runs every rule. `role` decides whether "block" actually blocks: an admin
 * sees the same findings but may override them with a reason.
 */
export function runChecks(doc: JsonNode, meta: CheckMeta): CheckReport {
  const findings = CHECKS.flatMap((check) => check(doc, meta))
  // Mention advice is separate: it needs context the pure rules do not, and it
  // is silent when the caller has none (a server save without the entity list).
  findings.push(
    ...mentionFindings(doc, {
      knownEntities: meta.knownEntities,
      entityStatusById: meta.entityStatusById,
    }),
  )
  const blocking = findings.filter((finding) => finding.severity === "block")
  const warnings = findings.filter((finding) => finding.severity === "warn")
  return {
    findings,
    blocking,
    warnings,
    canSubmit: meta.role === "admin" ? true : blocking.length === 0,
  }
}
