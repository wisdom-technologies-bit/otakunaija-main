/**
 * Aho-Corasick multi-pattern search.
 *
 * An article is matched against every entity name we hold, so the naive
 * approach runs one regex per name over every paragraph. Aho-Corasick walks the
 * text once and reports every pattern that ends at each position, which keeps
 * the cost linear in the length of the text no matter how many names the
 * database holds.
 *
 * Matching is case-insensitive. Offsets index the text as given, because the
 * scan runs over a lowercased copy and that copy is the same length as the
 * original for every Latin name we store. When a string lowercases to a
 * different length (the Turkish dotted I is the usual culprit) `find` falls back
 * to a per-pattern `indexOf` scan so offsets stay correct.
 *
 * The trie walks UTF-16 code units on both sides, so a pattern and the text it
 * matches are always measured the same way.
 */

export type PatternMatch = {
  /** Index of the matched pattern in the array passed to `buildAhoCorasick`. */
  pattern: number
  start: number
  /** Exclusive. */
  end: number
}

type TrieNode = {
  next: Map<string, number>
  fail: number
  /** Patterns that end at this node, including the ones inherited through fail links. */
  out: number[]
}

export type AhoCorasick = {
  patternCount: number
  find(text: string): PatternMatch[]
}

export function buildAhoCorasick(patterns: string[]): AhoCorasick {
  // The trie is keyed on the lowercased pattern, so its length is what the
  // offsets must use, not the length of the pattern as written.
  const keys = patterns.map((pattern) => pattern.toLowerCase())
  const nodes: TrieNode[] = [{ next: new Map(), fail: 0, out: [] }]

  keys.forEach((key, index) => {
    if (!key) return
    let state = 0
    for (let offset = 0; offset < key.length; offset += 1) {
      const char = key[offset]
      const existing = nodes[state].next.get(char)
      if (existing === undefined) {
        nodes.push({ next: new Map(), fail: 0, out: [] })
        const created = nodes.length - 1
        nodes[state].next.set(char, created)
        state = created
      } else {
        state = existing
      }
    }
    nodes[state].out.push(index)
  })

  // Breadth-first fail links: a failed step falls back to the longest proper
  // suffix of what we have read that is also a prefix of some pattern.
  const queue: number[] = []
  for (const child of nodes[0].next.values()) {
    nodes[child].fail = 0
    queue.push(child)
  }
  for (let head = 0; head < queue.length; head += 1) {
    const state = queue[head]
    for (const [char, child] of nodes[state].next) {
      let fallback = nodes[state].fail
      while (fallback !== 0 && !nodes[fallback].next.has(char)) fallback = nodes[fallback].fail
      const target = nodes[fallback].next.get(char)
      nodes[child].fail = target !== undefined && target !== child ? target : 0
      for (const inherited of nodes[nodes[child].fail].out) nodes[child].out.push(inherited)
      queue.push(child)
    }
  }

  function scan(haystack: string): PatternMatch[] {
    const matches: PatternMatch[] = []
    let state = 0
    for (let index = 0; index < haystack.length; index += 1) {
      const char = haystack[index]
      while (state !== 0 && !nodes[state].next.has(char)) state = nodes[state].fail
      state = nodes[state].next.get(char) ?? 0
      for (const pattern of nodes[state].out) {
        matches.push({ pattern, start: index - keys[pattern].length + 1, end: index + 1 })
      }
    }
    return matches
  }

  return {
    patternCount: patterns.length,
    find(text: string): PatternMatch[] {
      if (!text || keys.length === 0) return []
      const lower = text.toLowerCase()
      if (lower.length === text.length) return scan(lower)

      const matches: PatternMatch[] = []
      keys.forEach((key, index) => {
        if (!key) return
        let from = 0
        for (;;) {
          const at = lower.indexOf(key, from)
          if (at === -1) break
          matches.push({ pattern: index, start: at, end: at + key.length })
          from = at + 1
        }
      })
      return matches.sort((a, b) => a.start - b.start || a.end - b.end)
    },
  }
}
