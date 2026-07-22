import type { Database } from 'bun:sqlite'

export interface ClawWorkflowLogRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  workflow_id: number
  workflow_name: string
  name: string
  seq_id: number
  data: string
  logs: string
  status: string
  status_msg: string
  start_time: number | null
  end_time: number | null
  session_id: number
  task_id: number
  agent_id: number
}

export class ClawWorkflowLogStore {
  constructor(private readonly db: Database) {}

  add(input: {
    tenantId: number
    userId: number
    workflowId?: number
    workflowName: string
    name: string
    data: string
    seqId: number
    sessionId?: number
    taskId?: number
    agentId?: number
  }): number {
    const result = this.db
      .prepare(
        `INSERT INTO claw_workflow_log
        (tenant_id, user_id, workflow_id, workflow_name, name, data, seq_id, status, status_msg,
         start_time, session_id, task_id, agent_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'running', '', ?, ?, ?, ?)`
      )
      .run(
        input.tenantId,
        input.userId,
        input.workflowId ?? 0,
        input.workflowName,
        input.name,
        input.data,
        input.seqId,
        Date.now(),
        input.sessionId ?? 0,
        input.taskId ?? 0,
        input.agentId ?? 0
      )
    return Number(result.lastInsertRowid)
  }

  updateStatus(
    id: number,
    status: string,
    statusMsg?: string | null,
    data?: string,
    options?: { endTime?: number | null; startTime?: number | null }
  ): void {
    const fields = ['status = ?', 'end_time = ?']
    const values: unknown[] = [
      status,
      options?.endTime === undefined ? Date.now() : options.endTime,
    ]
    if (options?.startTime !== undefined) {
      fields.push('start_time = ?')
      values.push(options.startTime)
    }
    if (statusMsg !== undefined) {
      fields.push('status_msg = ?')
      values.push(statusMsg ?? '')
    }
    if (data !== undefined) {
      fields.push('data = ?')
      values.push(data)
    }
    values.push(id)
    this.db
      .prepare(`UPDATE claw_workflow_log SET ${fields.join(', ')} WHERE id = ?`)
      .run(...values)
  }

  clearLogs(id: number): void {
    this.db
      .prepare(`UPDATE claw_workflow_log SET logs = '' WHERE id = ?`)
      .run(id)
  }

  updateData(id: number, data: string): void {
    this.db
      .prepare(`UPDATE claw_workflow_log SET data = ? WHERE id = ?`)
      .run(data, id)
  }

  appendLog(id: number, content: string): void {
    if (!content) return
    this.db
      .prepare(
        `UPDATE claw_workflow_log SET logs = COALESCE(logs, '') || ? WHERE id = ?`
      )
      .run(content, id)
  }

  getLogs(id: number, startOffset = 0): { logs: string; total: number } | null {
    const row = this.db
      .prepare(`SELECT logs FROM claw_workflow_log WHERE id = ?`)
      .get(id) as { logs?: string | null } | undefined
    if (!row) return null
    const logs = row.logs ?? ''
    const offset = Math.max(0, Math.min(startOffset, logs.length))
    return { logs: logs.slice(offset), total: logs.length }
  }

  get(id: number): ClawWorkflowLogRow | null {
    return (
      (this.db
        .prepare(`SELECT * FROM claw_workflow_log WHERE id = ?`)
        .get(id) as ClawWorkflowLogRow | undefined) ?? null
    )
  }

  list(workflowId: number, tenantId: number): ClawWorkflowLogRow[] {
    return this.db
      .prepare(
        `SELECT * FROM claw_workflow_log WHERE workflow_id = ? AND tenant_id = ? ORDER BY id DESC`
      )
      .all(workflowId, tenantId) as ClawWorkflowLogRow[]
  }

  listByWorkflowName(
    workflowName: string,
    tenantId: number
  ): ClawWorkflowLogRow[] {
    return this.db
      .prepare(
        `SELECT * FROM claw_workflow_log WHERE workflow_name = ? AND tenant_id = ? ORDER BY id DESC`
      )
      .all(workflowName, tenantId) as ClawWorkflowLogRow[]
  }

  findLatestPausedBySession(input: {
    tenantId: number
    userId: number
    agentId: number
    sessionId: number
  }): ClawWorkflowLogRow | null {
    return (
      (this.db
        .prepare(
          `SELECT * FROM claw_workflow_log
          WHERE tenant_id = ? AND user_id = ? AND agent_id = ? AND session_id = ? AND status = 'paused'
          ORDER BY id DESC LIMIT 1`
        )
        .get(input.tenantId, input.userId, input.agentId, input.sessionId) as
        | ClawWorkflowLogRow
        | undefined) ?? null
    )
  }

  getNextSeqId(workflowId: number, tenantId: number): number {
    const row = this.db
      .prepare(
        `SELECT MAX(seq_id) as max_seq FROM claw_workflow_log WHERE workflow_id = ? AND tenant_id = ?`
      )
      .get(workflowId, tenantId) as { max_seq: number | null }
    return (row?.max_seq ?? 0) + 1
  }

  delete(id: number): void {
    this.db.prepare(`DELETE FROM claw_workflow_log WHERE id = ?`).run(id)
  }
}
