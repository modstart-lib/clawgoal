import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
} from 'fs'
import * as path from 'path'

export function readTextFileForRequest(
  filePath: string,
  opts: { startLine?: number; endLine?: number; maxLimits?: number } = {}
): string {
  const resolvedPath = path.resolve(filePath)
  const stat = statSync(resolvedPath)
  if (!stat.isFile()) throw new Error(`Not a file: ${filePath}`)

  const sl = opts.startLine ?? -1
  const el = opts.endLine ?? -1
  const maxLimits =
    opts.maxLimits !== undefined ? Math.min(opts.maxLimits, 10000) : undefined
  const useLineRange = sl !== -1 || el !== -1
  if (!useLineRange && stat.size > 256 * 1024 && maxLimits === undefined) {
    throw new Error(
      `File too large: ${stat.size} bytes. Use startLine/endLine to read in parts.`
    )
  }

  let content: string
  if (useLineRange) {
    const raw = readFileSync(resolvedPath, 'utf8')
    const lines = raw.split('\n')
    const from = sl !== -1 ? sl - 1 : 0
    const to = el !== -1 ? el : lines.length
    content = lines.slice(from, to).join('\n')
  } else if (maxLimits !== undefined) {
    const fd = openSync(resolvedPath, 'r')
    const buffer = Buffer.alloc(Math.max(1, maxLimits))
    try {
      const readBytes = readSync(fd, buffer, 0, buffer.length, 0)
      content = buffer.subarray(0, readBytes).toString('utf8')
    } finally {
      closeSync(fd)
    }
  } else {
    content = readFileSync(resolvedPath, 'utf8')
  }

  if (maxLimits !== undefined && content.length > maxLimits) {
    throw new Error(
      `Content length ${content.length} exceeds maxLimits ${maxLimits}. Use startLine/endLine to read in parts.`
    )
  }
  return content
}

export function statPathForRequest(filePath: string): {
  exists: boolean
  path: string
  type?: 'file' | 'directory' | 'other'
  size?: number
  mtimeMs?: number
} {
  const resolvedPath = path.resolve(filePath)
  if (!existsSync(resolvedPath)) return { exists: false, path: resolvedPath }
  const stat = statSync(resolvedPath)
  return {
    exists: true,
    path: resolvedPath,
    type: stat.isFile() ? 'file' : stat.isDirectory() ? 'directory' : 'other',
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  }
}

export function listDirForRequest(
  dirPath: string,
  opts: {
    recursive?: boolean
    maxDepth?: number
    include?: string
    limit?: number
  } = {}
): {
  path: string
  entries: Array<{
    name: string
    path: string
    type: 'file' | 'directory' | 'other'
    size: number
    mtimeMs: number
  }>
  truncated: boolean
} {
  const resolvedPath = path.resolve(dirPath)
  const stat = statSync(resolvedPath)
  if (!stat.isDirectory()) throw new Error(`Not a directory: ${dirPath}`)
  const entries: Array<{
    name: string
    path: string
    type: 'file' | 'directory' | 'other'
    size: number
    mtimeMs: number
  }> = []
  const includeRegex = opts.include ? globToRegex(opts.include) : null
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 1000))
  collectDirEntriesForRequest(resolvedPath, {
    recursive: opts.recursive === true,
    maxDepth: Math.max(1, opts.maxDepth ?? 1),
    includeRegex,
    limit,
    entries,
  })
  return { path: resolvedPath, entries, truncated: entries.length >= limit }
}

export function grepForRequest(
  pattern: string,
  searchPath: string,
  opts: { recursive?: boolean; ignoreCase?: boolean; include?: string } = {}
): string {
  if (!pattern || !searchPath) throw new Error('pattern and path are required.')
  const resolvedPath = path.resolve(searchPath)
  const regex = new RegExp(pattern, opts.ignoreCase ? 'i' : '')
  const includeRegex = opts.include ? globToRegex(opts.include) : null
  const files: string[] = []
  const stat = statSync(resolvedPath)
  if (stat.isFile()) {
    files.push(resolvedPath)
  } else if (stat.isDirectory()) {
    collectFilesForRequest(
      resolvedPath,
      opts.recursive !== false,
      includeRegex,
      files
    )
  }

  const results: string[] = []
  for (const file of files) {
    try {
      const content = readFileSync(file, 'utf8')
      const lines = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (regex.test(lines[i]!)) results.push(`${file}:${i + 1}:${lines[i]}`)
      }
    } catch {
      // skip unreadable files
    }
  }
  if (results.length === 0) return '(no matches)'
  const maxLines = 50
  if (results.length > maxLines) {
    return `Results truncated to ${maxLines} lines (${results.length} total):\n${results.slice(0, maxLines).join('\n')}`
  }
  return results.join('\n')
}

export function sha256FileSync(filePath: string): string {
  const hash = createHash('sha256')
  const fd = openSync(filePath, 'r')
  const buffer = Buffer.alloc(1024 * 1024)
  try {
    let bytesRead = 0
    do {
      bytesRead = readSync(fd, buffer, 0, buffer.length, null)
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead))
    } while (bytesRead > 0)
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/\\\\]*')
    .replace(/\?/g, '[^/\\\\]')
  return new RegExp(escaped + '$', 'i')
}

function collectFilesForRequest(
  dir: string,
  recursive: boolean,
  includeRegex: RegExp | null,
  results: string[]
): void {
  const entries = readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory() && recursive) {
      collectFilesForRequest(full, recursive, includeRegex, results)
    } else if (entry.isFile()) {
      if (!includeRegex || includeRegex.test(entry.name)) results.push(full)
    }
  }
}

function collectDirEntriesForRequest(
  dir: string,
  opts: {
    recursive: boolean
    maxDepth: number
    includeRegex: RegExp | null
    limit: number
    entries: Array<{
      name: string
      path: string
      type: 'file' | 'directory' | 'other'
      size: number
      mtimeMs: number
    }>
  },
  depth = 1
): void {
  if (opts.entries.length >= opts.limit) return
  const entries = readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (opts.entries.length >= opts.limit) return
    const full = path.join(dir, entry.name)
    const stat = statSync(full)
    const type = entry.isFile()
      ? 'file'
      : entry.isDirectory()
        ? 'directory'
        : 'other'
    if (!opts.includeRegex || opts.includeRegex.test(entry.name)) {
      opts.entries.push({
        name: entry.name,
        path: full,
        type,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      })
    }
    if (opts.recursive && entry.isDirectory() && depth < opts.maxDepth) {
      collectDirEntriesForRequest(full, opts, depth + 1)
    }
  }
}
