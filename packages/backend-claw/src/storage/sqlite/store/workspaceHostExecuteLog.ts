import type { Database, Statement } from 'bun:sqlite'
import { makeSqlHelper } from '../../../../../backend/src/storage/sqlite.js'
import type {
  AddWorkspaceHostExecuteLogInput,
  PaginateExecuteLogInput,
  UpdateWorkspaceHostExecuteLogInput,
  WorkspaceHostExecuteLogRow,
} from '../../store/workspaceHostExecuteLog.js'

export class SqliteClawWorkspaceHostExecuteLogStore {
  private sql: (query: string) => Statement
  constructor(db: Database) {
    this.sql = makeSqlHelper(db, (q) => q)
  }

  insert(input: AddWorkspaceHostExecuteLogInput): WorkspaceHostExecuteLogRow {
    const info = this.sql(
      `
      INSERT INTO claw_workspace_host_execute_log
        (created_at, updated_at, tenant_id, user_id, workspace_host_id, workspace_host_name,
         workspace_host_title, ai_executor_name, ai_executor_title, model, cwd, session_id,
         prompt_len, status, started_at)
      VALUES
        (datetime('now', 'localtime'), datetime('now', 'localtime'),
         $tenantId, $userId, $workspaceHostId, $workspaceHostName,
         $workspaceHostTitle, $aiExecutorName, $aiExecutorTitle, $model, $cwd, $sessionId,
         $promptLen, 'running', datetime('now', 'localtime'))
      `
    ).run({
      tenantId: input.tenantId,
      userId: input.userId,
      workspaceHostId: input.workspaceHostId,
      workspaceHostName: input.workspaceHostName ?? null,
      workspaceHostTitle: input.workspaceHostTitle ?? null,
      aiExecutorName: input.aiExecutorName,
      aiExecutorTitle: input.aiExecutorTitle ?? null,
      model: input.model ?? null,
      cwd: input.cwd ?? null,
      sessionId: input.sessionId ?? null,
      promptLen: input.promptLen ?? 0,
    })
    return this.findById(Number(info.lastInsertRowid))!
  }

  findById(id: number): WorkspaceHostExecuteLogRow | undefined {
    return this.sql(
      'SELECT * FROM claw_workspace_host_execute_log WHERE id = ?'
    ).get(id) as WorkspaceHostExecuteLogRow | undefined
  }

  update(id: number, input: UpdateWorkspaceHostExecuteLogInput): void {
    this.sql(
      `
      UPDATE claw_workspace_host_execute_log
      SET status = $status,
          result_msg = $resultMsg,
          finished_at = $finishedAt,
          duration_ms = $durationMs
      WHERE id = $id
      `
    ).run({
      id,
      status: input.status,
      resultMsg: input.resultMsg ?? null,
      finishedAt: input.finishedAt ?? null,
      durationMs: input.durationMs ?? 0,
    })
  }

  paginate(input: PaginateExecuteLogInput): {
    records: WorkspaceHostExecuteLogRow[]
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
      conditions.push(
        '(workspace_host_title LIKE $keyword OR ai_executor_name LIKE $keyword OR ai_executor_title LIKE $keyword OR cwd LIKE $keyword)'
      )
      params.keyword = `%${input.keyword}%`
    }
    if (input.status) {
      conditions.push('status = $status')
      params.status = input.status
    }
    if (input.workspaceHostId !== undefined && input.workspaceHostId !== null) {
      conditions.push('workspace_host_id = $workspaceHostId')
      params.workspaceHostId = input.workspaceHostId
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const countResult = this.sql(
      `SELECT COUNT(*) as cnt FROM claw_workspace_host_execute_log ${where}`
    ).get(params) as { cnt: number } | undefined
    const total = countResult?.cnt ?? 0

    const offset = (input.page - 1) * input.pageSize
    const records = this.sql(
      `SELECT * FROM claw_workspace_host_execute_log ${where} ORDER BY id DESC LIMIT $pageSize OFFSET $offset`
    ).all({ ...params, offset }) as WorkspaceHostExecuteLogRow[]

    return { records, total }
  }

  delete(id: number): boolean {
    const row = this.findById(id)
    if (!row) return false
    this.sql('DELETE FROM claw_workspace_host_execute_log WHERE id = ?').run(id)
    return true
  }
}
