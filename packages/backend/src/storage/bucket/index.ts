/**
 * 通用文本存储与搜索 — TextBucket
 *
 * 基于 SQLite FTS5 实现的轻量全文检索桶，
 * 适合小规模（< 100K 条）文本数据的持久化与 BM25 搜索。
 */

export type {
  ITextBucket,
  TextBucketEntry,
  TextBucketSearchResult,
} from './bucket.js'
export { SqliteTextBucket } from './sqliteBucket.js'
