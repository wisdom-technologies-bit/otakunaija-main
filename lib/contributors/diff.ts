/**
 * A small line diff for the review screen ("what changes if I approve this edit
 * of a live post"). LCS over lines, capped so a huge article cannot hang the
 * renderer. Pure and tested.
 */

export type DiffRow = { type: "same" | "added" | "removed"; text: string; oldLine?: number; newLine?: number }

const MAX_LINES = 1200

export function diffLines(before: string, after: string): DiffRow[] {
  if (before === "" && after === "") return []
  const a = before.split("\n").slice(0, MAX_LINES)
  const b = after.split("\n").slice(0, MAX_LINES)

  // Classic LCS table. 1200x1200 worst case is 1.4M cells; acceptable for an
  // admin screen and never reached by a normal article.
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }

  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ type: "same", text: a[i], oldLine: i + 1, newLine: j + 1 })
      i += 1
      j += 1
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ type: "removed", text: a[i], oldLine: i + 1 })
      i += 1
    } else {
      rows.push({ type: "added", text: b[j], newLine: j + 1 })
      j += 1
    }
  }
  while (i < a.length) {
    rows.push({ type: "removed", text: a[i], oldLine: i + 1 })
    i += 1
  }
  while (j < b.length) {
    rows.push({ type: "added", text: b[j], newLine: j + 1 })
    j += 1
  }
  return rows
}

/** True when the two bodies are identical. */
export function isUnchanged(before: string, after: string): boolean {
  return before === after
}

/** How many lines differ, for a one-line summary. */
export function diffSummary(rows: DiffRow[]): { added: number; removed: number } {
  return {
    added: rows.filter((row) => row.type === "added").length,
    removed: rows.filter((row) => row.type === "removed").length,
  }
}
