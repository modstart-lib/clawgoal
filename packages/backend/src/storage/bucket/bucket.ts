/**
 * TextBucket — 通用文本存储与全文搜索接口
 *
 * 每个 bucket 是一个独立的命名空间，底层基于 SQLite FTS5 实现 BM25 全文检索。
 * 适合小规模（< 100K 条）文本数据的写入与搜索场景。
 */

// ─── Types ───────────────────────────────────────────────────────────────────

export interface TextBucketEntry {
  /** 唯一标识（upsert 依据） */
  scope: string
  /** 待索引的文本内容 */
  content: string
  /** 附加元数据（搜索时原样返回） */
  metadata?: Record<string, unknown>
}

export interface TextBucketSearchResult {
  /** 自增主键 ID */
  id: number
  /** 唯一标识 */
  scope: string
  /** BM25 相关度分值（越高越匹配） */
  score: number
  /** 文本内容 */
  content: string
  /** 附加元数据 */
  metadata: Record<string, unknown>
}

// ─── Interface ───────────────────────────────────────────────────────────────

export interface ITextBucket {
  /** Bucket 名称 */
  readonly name: string

  /**
   * 写入一条记录。
   * 若 scope 已存在则更新内容与元数据，否则新增。
   */
  put(
    scope: string,
    content: string,
    metadata?: Record<string, unknown>
  ): Promise<void>

  /** 批量写入（事务内执行） */
  putBatch(entries: TextBucketEntry[]): Promise<void>

  /**
   * 全文搜索，按 BM25 相关度降序排列。
   * @param query 搜索关键词（FTS5 标准查询语法）
   * @param limit 返回条数上限（默认 20）
   */
  search(query: string, limit?: number): Promise<TextBucketSearchResult[]>

  /** 删除指定 scope 的记录 */
  delete(scope: string): Promise<void>

  /** 清空 bucket 所有数据 */
  clear(): Promise<void>
}
