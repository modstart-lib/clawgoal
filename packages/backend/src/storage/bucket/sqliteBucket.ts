/**
 * SqliteTextBucket — 基于 bun:sqlite + FTS5 的通用文本存储与全文搜索实现
 *
 * 每个 bucket 对应一个独立 SQLite 文件 data/db/bucket_<name>.db。
 * - data 表：主数据存储（支持完整 SQL）
 * - fts 表：FTS5 全文索引（rowid 与 data.id 一一对应）
 * - 索引同步在代码中进行（无触发器），简单可靠
 */

import { Database } from 'bun:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { resolvePath } from '../../config/env.js'
import { createNamedLogger } from '../../utils/logger.js'
import type {
  ITextBucket,
  TextBucketEntry,
  TextBucketSearchResult,
} from './bucket.js'

const logger = createNamedLogger('storage_bucket')

// ─── Pragmas ──────────────────────────────────────────────────────────────────

function applyPragmas(db: Database): void {
  db.run('PRAGMA journal_mode = WAL')
  db.run('PRAGMA synchronous = NORMAL')
  db.run('PRAGMA cache_size = -1000')
  db.run('PRAGMA mmap_size = 0')
  db.run('PRAGMA journal_size_limit = 16777216')
  db.run('PRAGMA wal_autocheckpoint = 1000')
}

// ─── Schema DDL ───────────────────────────────────────────────────────────────

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS data (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  scope      TEXT    NOT NULL UNIQUE,
  content    TEXT    NOT NULL,
  metadata   TEXT    NOT NULL DEFAULT '{}',
  updated_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(
  scope UNINDEXED,
  content,
  metadata UNINDEXED,
  tokenize='unicode61'
);
`

// ─── CJK text pre-processing ──────────────────────────────────────────────────

/**
 * FTS5's unicode61 tokenizer doesn't recognize CJK characters as token chars,
 * so we insert a space after each CJK character to make them individually searchable.
 *
 * Example: "截图测试" → "截 图 测 试"
 *          "image截图" → "image 截 图"
 */
const CJK_RE = /([\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff])/g

function addCjkSpacing(text: string): string {
  return text.replace(CJK_RE, '$1 ').replace(/\s+/g, ' ').trim()
}

// ─── Json helpers ────────────────────────────────────────────────────────────

function jsonStringify(val: unknown): string {
  return JSON.stringify(val)
}

function jsonParse(val: string): Record<string, unknown> {
  try {
    return JSON.parse(val) as Record<string, unknown>
  } catch {
    return {}
  }
}

// ─── SqliteTextBucket ─────────────────────────────────────────────────────────

export class SqliteTextBucket implements ITextBucket {
  readonly name: string
  private db: Database

  constructor(name: string) {
    this.name = name
    this.db = this.openDb(name)
    logger.info(`TextBucket "${name}" initialized`)
  }

  private openDb(name: string): Database {
    const dbPath = resolvePath(`data/db/bucket_${name}.db`)
    const dir = path.dirname(dbPath)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

    const db = new Database(dbPath)
    applyPragmas(db)
    db.exec(SCHEMA_SQL)
    return db
  }

  // ─── put (upsert) ─────────────────────────────────────────────────────────

  put(
    scope: string,
    content: string,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    const metaJson = metadata ? jsonStringify(metadata) : '{}'
    const ftsContent = addCjkSpacing(content)

    this.db.transaction(() => {
      // Check if scope already exists
      const existing = this.db
        .prepare('SELECT id FROM data WHERE scope = ?')
        .get(scope) as { id: number } | null

      if (existing) {
        // Update data table (store original content)
        this.db
          .prepare(
            `UPDATE data SET content = ?, metadata = ?, updated_at = datetime('now','localtime') WHERE scope = ?`
          )
          .run(content, metaJson, scope)

        // Sync FTS: delete old index entry by rowid, then re-insert
        this.db.prepare('DELETE FROM fts WHERE rowid = ?').run(existing.id)
        this.db
          .prepare(
            'INSERT INTO fts(rowid, scope, content, metadata) VALUES (?, ?, ?, ?)'
          )
          .run(existing.id, scope, ftsContent, metaJson)
      } else {
        // Insert new row into data table
        const info = this.db
          .prepare(
            'INSERT INTO data (scope, content, metadata) VALUES (?, ?, ?)'
          )
          .run(scope, content, metaJson)

        const rowid = Number(info.lastInsertRowid)
        // Insert into FTS index with matching rowid
        this.db
          .prepare(
            'INSERT INTO fts(rowid, scope, content, metadata) VALUES (?, ?, ?, ?)'
          )
          .run(rowid, scope, ftsContent, metaJson)
      }
    })()

    return Promise.resolve()
  }

  // ─── putBatch ─────────────────────────────────────────────────────────────

  async putBatch(entries: TextBucketEntry[]): Promise<void> {
    if (entries.length === 0) return

    this.db.transaction(() => {
      const findStmt = this.db.prepare('SELECT id FROM data WHERE scope = ?')
      const updateData = this.db.prepare(
        `UPDATE data SET content = ?, metadata = ?, updated_at = datetime('now','localtime') WHERE scope = ?`
      )
      const deleteFts = this.db.prepare('DELETE FROM fts WHERE rowid = ?')
      const insertFts = this.db.prepare(
        'INSERT INTO fts(rowid, scope, content, metadata) VALUES (?, ?, ?, ?)'
      )
      const insertData = this.db.prepare(
        'INSERT INTO data (scope, content, metadata) VALUES (?, ?, ?)'
      )

      for (const e of entries) {
        const metaJson = e.metadata ? jsonStringify(e.metadata) : '{}'
        const ftsContent = addCjkSpacing(e.content)
        const existing = findStmt.get(e.scope) as { id: number } | null

        if (existing) {
          updateData.run(e.content, metaJson, e.scope)
          deleteFts.run(existing.id)
          insertFts.run(existing.id, e.scope, ftsContent, metaJson)
        } else {
          const info = insertData.run(e.scope, e.content, metaJson)
          insertFts.run(
            Number(info.lastInsertRowid),
            e.scope,
            ftsContent,
            metaJson
          )
        }
      }
    })()
  }

  // ─── search ───────────────────────────────────────────────────────────────

  search(query: string, limit = 20): Promise<TextBucketSearchResult[]> {
    const trimmed = query.trim()

    if (!trimmed) {
      // Empty query: return all records (most recently updated first)
      const rows = this.db
        .prepare(
          'SELECT id, scope, content, metadata, 0 as score FROM data ORDER BY updated_at DESC LIMIT ?'
        )
        .all(limit) as Array<{
        id: number
        scope: string
        content: string
        metadata: string
        score: number
      }>
      return Promise.resolve(
        rows.map((r) => ({
          id: r.id,
          scope: r.scope,
          score: r.score,
          content: r.content,
          metadata: jsonParse(r.metadata),
        }))
      )
    }

    // Pre-process query to match the spaced CJK tokens in the index
    const ftsQuery = addCjkSpacing(trimmed)

    // BM25: raw bm25() returns non-negative, lower = better match.
    // Normalize to (0, 1] where higher = better: score = 1 / (1 + bm25).
    // bm25(fts, k1, b): k1=1.0 (standard), b=0.75 (moderate length normalization)
    const rows = this.db
      .prepare(
        `SELECT d.id, d.scope, d.content, d.metadata,
                1.0 / (1.0 + bm25(fts, 1.0, 0.75)) as score
         FROM fts
         JOIN data d ON fts.rowid = d.id
         WHERE fts MATCH ?
         ORDER BY score DESC
         LIMIT ?`
      )
      .all(ftsQuery, limit) as Array<{
      id: number
      scope: string
      content: string
      metadata: string
      score: number
    }>

    return Promise.resolve(
      rows.map((r) => ({
        id: r.id,
        scope: r.scope,
        score: r.score,
        content: r.content,
        metadata: jsonParse(r.metadata),
      }))
    )
  }

  // ─── delete ───────────────────────────────────────────────────────────────

  delete(scope: string): Promise<void> {
    this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT id FROM data WHERE scope = ?')
        .get(scope) as { id: number } | null
      if (existing) {
        this.db.prepare('DELETE FROM data WHERE id = ?').run(existing.id)
        this.db.prepare('DELETE FROM fts WHERE rowid = ?').run(existing.id)
      }
    })()

    return Promise.resolve()
  }

  // ─── clear ────────────────────────────────────────────────────────────────

  clear(): Promise<void> {
    this.db.transaction(() => {
      this.db.run('DELETE FROM data')
      this.db.run("INSERT INTO fts(fts) VALUES('rebuild')")
    })()
    return Promise.resolve()
  }

  // ─── close (optional cleanup) ─────────────────────────────────────────────

  close(): void {
    this.db.close()
  }
}
