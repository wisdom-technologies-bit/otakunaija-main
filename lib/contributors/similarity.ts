/**
 * Originality and duplicate signals.
 *
 * These are SIGNALS FOR THE EDITOR, never verdicts. Nothing here rejects a
 * submission; the report is stored in `contributor_submissions.similarity` and
 * shown on the review screen.
 *
 * Cost, stated plainly: comparing a body against every post ever written is
 * O(corpus). We avoid that in two ways:
 *   1. a candidate filter — only the most recent `CANDIDATE_LIMIT` posts and
 *      submissions are considered, and candidates whose length differs by more
 *      than 3x are skipped without tokenising;
 *   2. MinHash — each document is reduced to a 64-value signature, so a
 *      comparison is 64 integer comparisons instead of a set intersection.
 * Both run inside the submit action (one request, a few hundred ms on Neon with
 * a few hundred candidates). There is no background job and no extension
 * (no pg_trgm), so it works on a stock Neon database.
 */

export const CANDIDATE_LIMIT = 400
export const SHINGLE_SIZE = 5
export const MINHASH_HASHES = 64
/** Title trigram Jaccard above this is reported. */
export const TITLE_FLAG_THRESHOLD = 0.7
/** Body 5-gram Jaccard above this is reported. */
export const BODY_FLAG_THRESHOLD = 0.45

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "of", "to", "in", "on", "for", "with", "is", "are", "was",
  "were", "be", "been", "it", "its", "this", "that", "as", "at", "by", "from", "his", "her", "their",
  "you", "your", "we", "our", "they", "he", "she", "not", "no", "so", "if", "than", "then", "into",
])

/** Lower-cased words, markdown syntax and punctuation removed. */
export function normaliseWords(text: string): string[] {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~|]/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1)
}

/** Title tokens: words without stop words. */
export function normaliseTitle(title: string): string[] {
  return normaliseWords(title).filter((word) => !STOP_WORDS.has(word))
}

/** Character trigrams of the normalised title, padded so short titles still match. */
export function titleTrigrams(title: string): Set<string> {
  const value = ` ${normaliseTitle(title).join(" ")} `
  const grams = new Set<string>()
  for (let i = 0; i + 3 <= value.length; i += 1) grams.add(value.slice(i, i + 3))
  return grams
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let intersection = 0
  for (const value of small) if (large.has(value)) intersection += 1
  return intersection / (a.size + b.size - intersection)
}

export function titleSimilarity(a: string, b: string): number {
  return jaccard(titleTrigrams(a), titleTrigrams(b))
}

/** Word n-grams of the normalised body. */
export function shingles(text: string, size = SHINGLE_SIZE): Set<string> {
  const words = normaliseWords(text)
  const set = new Set<string>()
  if (words.length < size) {
    if (words.length > 0) set.add(words.join(" "))
    return set
  }
  for (let i = 0; i + size <= words.length; i += 1) set.add(words.slice(i, i + size).join(" "))
  return set
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** Deterministic (a, b) pairs for the MinHash permutations. */
const PERMUTATIONS: { a: number; b: number }[] = Array.from({ length: MINHASH_HASHES }, (_, index) => ({
  a: (index * 2 + 1) % 4294967291 || 1,
  b: (index * 2654435761) % 4294967291,
}))

/** 64-value MinHash signature of a shingle set. */
export function minhashSignature(set: Set<string>, hashes = MINHASH_HASHES): number[] {
  const signature = new Array<number>(hashes).fill(0xffffffff)
  for (const shingle of set) {
    const base = fnv1a(shingle)
    for (let i = 0; i < hashes; i += 1) {
      const perm = PERMUTATIONS[i % PERMUTATIONS.length]
      const value = ((perm.a * base + perm.b) % 4294967291) >>> 0
      if (value < signature[i]) signature[i] = value
    }
  }
  return signature
}

/** Estimated Jaccard from two MinHash signatures. */
export function estimateJaccard(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length)
  if (length === 0) return 0
  let equal = 0
  for (let i = 0; i < length; i += 1) if (a[i] === b[i]) equal += 1
  return equal / length
}

export type SimilarityCandidate = {
  kind: "post" | "submission"
  id: number
  title: string
  /** Plain text (markdown is fine; it is normalised). Omit for a title-only candidate. */
  body?: string
}

export type MatchHit = { kind: "post" | "submission"; id: number; title: string; score: number }

/**
 * Title and body comparison against candidates.
 * A length filter keeps the expensive tokenising off obvious non-matches.
 */
export function findDuplicates(
  input: { title: string; body: string },
  candidates: SimilarityCandidate[],
): { titleMatches: MatchHit[]; bodyMatches: MatchHit[] } {
  const inputWords = normaliseWords(input.body).length
  const inputShingles = shingles(input.body)
  const inputSignature = inputShingles.size > 0 ? minhashSignature(inputShingles) : []

  const titleMatches: MatchHit[] = []
  const bodyMatches: MatchHit[] = []

  for (const candidate of candidates.slice(0, CANDIDATE_LIMIT)) {
    const titleScore = titleSimilarity(input.title, candidate.title)
    if (titleScore >= TITLE_FLAG_THRESHOLD) {
      titleMatches.push({
        kind: candidate.kind,
        id: candidate.id,
        title: candidate.title,
        score: Number(titleScore.toFixed(3)),
      })
    }

    if (!candidate.body || inputSignature.length === 0) continue
    const candidateWords = normaliseWords(candidate.body).length
    if (candidateWords === 0) continue
    // Cheap length filter: 5-gram Jaccard cannot exceed this bound.
    const bound = (2 * Math.min(inputWords, candidateWords)) / (inputWords + candidateWords)
    if (bound < BODY_FLAG_THRESHOLD) continue

    const candidateShingles = shingles(candidate.body)
    const score =
      candidateShingles.size <= 400
        ? jaccard(inputShingles, candidateShingles)
        : estimateJaccard(inputSignature, minhashSignature(candidateShingles))
    if (score >= BODY_FLAG_THRESHOLD) {
      bodyMatches.push({
        kind: candidate.kind,
        id: candidate.id,
        title: candidate.title,
        score: Number(score.toFixed(3)),
      })
    }
  }

  titleMatches.sort((a, b) => b.score - a.score)
  bodyMatches.sort((a, b) => b.score - a.score)
  return { titleMatches: titleMatches.slice(0, 5), bodyMatches: bodyMatches.slice(0, 5) }
}

/** Overlap between the submitted body and one fetched source document. */
export function sourceCopyScore(body: string, sourceText: string): number {
  const bodyShingles = shingles(body)
  const sourceShingles = shingles(sourceText)
  if (bodyShingles.size === 0 || sourceShingles.size === 0) return 0
  if (bodyShingles.size <= 400 && sourceShingles.size <= 400) {
    return Number(jaccard(bodyShingles, sourceShingles).toFixed(3))
  }
  return Number(estimateJaccard(minhashSignature(bodyShingles), minhashSignature(sourceShingles)).toFixed(3))
}

export type PatternFlag = { code: string; detail: string }

/**
 * Spam and quality patterns that are cheap to compute and useful to an editor.
 * None of these is a rejection rule.
 */
export function detectPatterns(body: string, links: { href: string; isImage: boolean }[]): PatternFlag[] {
  const flags: PatternFlag[] = []
  const words = normaliseWords(body)
  const rawLetters = body.replace(/[^A-Za-z]/g, "")
  const upperLetters = body.replace(/[^A-Z]/g, "")
  const capsRatio = rawLetters.length > 40 ? upperLetters.length / rawLetters.length : 0
  if (capsRatio > 0.5) {
    flags.push({ code: "all_caps", detail: `${Math.round(capsRatio * 100)}% of letters are capitals` })
  }

  const externalLinks = links.filter((link) => !link.isImage && /^https?:\/\//i.test(link.href))
  if (externalLinks.length > 6) {
    flags.push({ code: "many_links", detail: `${externalLinks.length} external links` })
  }

  if (words.length > 0 && externalLinks.length >= 2 && words.length < externalLinks.length * 40) {
    flags.push({ code: "link_heavy", detail: "most of the body is links" })
  }

  if (words.length < 40 && externalLinks.length > 0) {
    flags.push({ code: "link_only", detail: "very short body with a link" })
  }

  // Repeated paragraphs (the same 30+ word block twice).
  const paragraphs = body
    .split(/\n{2,}/)
    .map((paragraph) => normaliseWords(paragraph).join(" "))
    .filter((paragraph) => paragraph.split(" ").length >= 30)
  const seen = new Set<string>()
  let repeated = 0
  for (const paragraph of paragraphs) {
    if (seen.has(paragraph)) repeated += 1
    seen.add(paragraph)
  }
  if (repeated > 0) flags.push({ code: "repeated_paragraphs", detail: `${repeated} repeated block(s)` })

  // Very short sentences, averaged: a common machine-bulk signature.
  const sentences = body
    .split(/[.!?]+\s/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
  if (sentences.length >= 10) {
    const average = sentences.reduce((sum, sentence) => sum + sentence.split(/\s+/).length, 0) / sentences.length
    if (average < 5) flags.push({ code: "choppy_sentences", detail: `average ${average.toFixed(1)} words per sentence` })
  }

  return flags
}
