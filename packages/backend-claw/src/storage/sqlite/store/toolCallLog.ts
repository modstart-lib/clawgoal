import type { Database, Statement } from 'bun:sqlite'
import { makeSqlHelper } from '../../../../../backend/src/storage/sqlite.js'
import type {
  AddToolCallLogInput,
  PaginateToolCallLogInput,
  ToolCallLogRow,
} from '../../store/toolCallLog.js'

export class SqliteClawToolCallLogStore {
  private sql: (query: string) => Statement
  constructor(db: Database) {
    this.sql = makeSqlHelper(db, (q) => q)
  }

  insert(input: AddToolCallLogInput): ToolCallLogRow {
    const info = this.sql(
      `
      INSERT INTO claw_tool_call_log
        (created_at, updated_at, tenant_id, user_id, agent_id, session_id, task_id,
         tool_name, tool_call_id, args, result, success, internal, meta_json,
         started_at, finished_at, duration_ms)
      VALUES
        (datetime('now', 'localtime'), datetime('now', 'localtime'),
         $tenantId, $userId, $agentId, $sessionId, $taskId,
         $toolName, $toolCallId, $args, $result, $success, $internal, $metaJson,
         $startedAt, $finishedAt, $durationMs)
      `
    ).run({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      taskId: input.taskId ?? null,
      toolName: input.toolName,
      toolCallId: input.toolCallId,
      args: input.args,
      result: input.result ?? null,
      success: input.success ? 1 : 0,
      internal: input.internal ? 1 : 0,
      metaJson: JSON.stringify(input.meta),
      startedAt: input.startedAt,
      finishedAt: input.finishedAt ?? null,
      durationMs: input.durationMs,
    })
    return this.findById(Number(info.lastInsertRowid))!
  }

  findById(id: number): ToolCallLogRow | undefined {
    return this.sql('SELECT * FROM claw_tool_call_log WHERE id = ?').get(id) as
      | ToolCallLogRow
      | undefined
  }

  paginate(input: PaginateToolCallLogInput): {
    records: ToolCallLogRow[]
    total: number
  } {
    const conditions: string[] = ['tenant_id = $tenantId', 'user_id = $userId']
    const params: Record<string, unknown> = {
      tenantId: input.tenantId,
      userId: input.userId,
      page: input.page,
      pageSize: input.pageSize,
    }

    if (input.keyword) {
      conditions.push('(tool_name LIKE $keyword OR tool_call_id LIKE $keyword)')
      params.keyword = `%${input.keyword}%`
    }
    if (input.toolName) {
      conditions.push('tool_name = $toolName')
      params.toolName = input.toolName
    }
    if (input.agentId !== undefined && input.agentId !== null) {
      conditions.push('agent_id = $agentId')
      params.agentId = input.agentId
    }
    if (input.sessionId !== undefined && input.sessionId !== null) {
      conditions.push('session_id = $sessionId')
      params.sessionId = input.sessionId
    }
    if (input.success !== undefined && input.success !== null) {
      conditions.push('success = $success')
      params.success = input.success
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const countResult = this.sql(
      `SELECT COUNT(*) as cnt FROM claw_tool_call_log ${where}`
    ).get(params) as { cnt: number } | undefined
    const total = countResult?.cnt ?? 0

    const offset = (input.page - 1) * input.pageSize
    const records = this.sql(
      `SELECT * FROM claw_tool_call_log ${where} ORDER BY id DESC LIMIT $pageSize OFFSET $offset`
    ).all({ ...params, offset }) as ToolCallLogRow[]

    return { records, total }
  }

  delete(id: number): boolean {
    const row = this.findById(id)
    if (!row) return false
    this.sql('DELETE FROM claw_tool_call_log WHERE id = ?').run(id)
    return true
  }

  deleteOld(keepCount: number): void {
    this.sql(
      `DELETE FROM claw_tool_call_log WHERE id NOT IN (SELECT id FROM claw_tool_call_log ORDER BY id DESC LIMIT $keepCount)`
    ).run({ keepCount })
  }
}
