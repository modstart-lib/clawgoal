/**
 * Unified diff parsing utilities wrapping `parse-diff`.
 *
 * All functions accept raw unified diff text (as produced by `git diff`)
 * and return structured results via `parse-diff`.
 */
import parseDiff from 'parse-diff'
import type { File } from 'parse-diff'

export type { File, Chunk, Change } from 'parse-diff'

/** Per-file diff statistics */
export interface DiffFileStat {
  path: string
  additions: number
  deletions: number
}

/**
 * Parse a unified diff and return per-file statistics.
 * Returns an empty array for null/empty input.
 */
export function parseDiffFiles(
  diff: string | null | undefined
): DiffFileStat[] {
  if (!diff) return []
  const files = parseDiff(diff)
  return files
    .filter((f): f is File & { to: string } => !!f.to)
    .map((f) => ({
      path: f.to,
      additions: f.additions,
      deletions: f.deletions,
    }))
}

/**
 * Count total additions and deletions across all files in a unified diff.
 */
export function parseDiffStats(diff: string | null | undefined): {
  additions: number
  deletions: number
} {
  if (!diff) return { additions: 0, deletions: 0 }
  const files = parseDiff(diff)
  let additions = 0
  let deletions = 0
  for (const f of files) {
    additions += f.additions
    deletions += f.deletions
  }
  return { additions, deletions }
}

/**
 * Extract paths of newly added files from a unified diff.
 * A file is considered "new" when it has the `new: true` flag
 * (corresponds to `new file mode` in the raw diff).
 */
export function parseNewFilePaths(diff: string | null | undefined): string[] {
  if (!diff) return []
  const files = parseDiff(diff)
  return files.filter((f) => f.new && f.to).map((f) => f.to!)
}

/**
 * Extract paths of all changed files (added, modified, deleted) from a unified diff.
 */
export function parseChangedFiles(diff: string | null | undefined): string[] {
  if (!diff) return []
  const files = parseDiff(diff)
  return files.filter((f) => f.to).map((f) => f.to!)
}
