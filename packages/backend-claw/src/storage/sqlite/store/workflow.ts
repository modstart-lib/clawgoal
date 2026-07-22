import type { Database } from 'bun:sqlite'
import { safeJsonParse } from '../../../../../backend/src/utils/json.js'

interface WorkflowDbRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  name: string
  title: string
  description: string
  source: string
  kind: string
  role_name: string | null
  workflow_key: string | null
  readonly: number
  callable: number
  continuation_only: number
  input_schema: string
  output_schema: string
  agent_ids: string
  enable: number
  models: string
  data: string
  hook_enable: number
  hook_token: string | null
}

export interface ClawWorkflowRow extends Omit<
  WorkflowDbRow,
  'input_schema' | 'output_schema' | 'agent_ids' | 'models' | 'data'
> {
  inputSchema: any[]
  outputSchema: any[]
  agentIds: number[]
  models: Record<string, any>
  data: any
}

export class ClawWorkflowStore {
  constructor(private readonly db: Database) {}

  private map(row: WorkflowDbRow): ClawWorkflowRow {
    return {
      ...row,
      inputSchema: safeJsonParse(row.input_schema, [], 'claw.workflow.input'),
      outputSchema: safeJsonParse(
        row.output_schema,
        [],
        'claw.workflow.output'
      ),
      agentIds: safeJsonParse(row.agent_ids, [], 'claw.workflow.agentIds'),
      models: safeJsonParse(row.models, {}, 'claw.workflow.models'),
      data: safeJsonParse(row.data, {}, 'claw.workflow.data'),
    }
  }

  add(
    tenantId: number,
    userId: number,
    input: {
      name: string
      title: string
      description?: string
      inputSchema?: any[]
      outputSchema?: any[]
      agentIds?: number[]
      enable?: boolean
      models?: Record<string, any>
      data?: any
      hookEnable?: boolean
      hookToken?: string
    }
  ): number {
    const result = this.db
      .prepare(
        `INSERT INTO claw_workflow
        (tenant_id, user_id, name, title, description, source, kind, readonly, callable,
         continuation_only, input_schema, output_schema, agent_ids, enable, models, data,
         hook_enable, hook_token)
        VALUES (?, ?, ?, ?, ?, 'user', 'userWorkflow', 0, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        tenantId,
        userId,
        input.name,
        input.title,
        input.description ?? '',
        JSON.stringify(input.inputSchema ?? []),
        JSON.stringify(input.outputSchema ?? []),
        JSON.stringify(input.agentIds ?? []),
        input.enable === false ? 0 : 1,
        JSON.stringify(input.models ?? {}),
        JSON.stringify(input.data ?? {}),
        input.hookEnable === true ? 1 : 0,
        input.hookToken ?? null
      )
    return Number(result.lastInsertRowid)
  }

  edit(
    id: number,
    tenantId: number,
    updates: Partial<{
      name: string
      title: string
      description: string
      inputSchema: any[]
      outputSchema: any[]
      agentIds: number[]
      enable: boolean
      models: Record<string, any>
      data: any
      hookEnable: boolean
      hookToken: string
    }>
  ): void {
    const fields: string[] = []
    const values: unknown[] = []
    const push = (field: string, value: unknown) => {
      fields.push(`${field} = ?`)
      values.push(value)
    }
    if (updates.name !== undefined) push('name', updates.name)
    if (updates.title !== undefined) push('title', updates.title)
    if (updates.description !== undefined)
      push('description', updates.description)
    if (updates.inputSchema !== undefined)
      push('input_schema', JSON.stringify(updates.inputSchema))
    if (updates.outputSchema !== undefined)
      push('output_schema', JSON.stringify(updates.outputSchema))
    if (updates.agentIds !== undefined)
      push('agent_ids', JSON.stringify(updates.agentIds))
    if (updates.enable !== undefined) push('enable', updates.enable ? 1 : 0)
    if (updates.models !== undefined)
      push('models', JSON.stringify(updates.models))
    if (updates.data !== undefined) push('data', JSON.stringify(updates.data))
    if (updates.hookEnable !== undefined)
      push('hook_enable', updates.hookEnable ? 1 : 0)
    if (updates.hookToken !== undefined) push('hook_token', updates.hookToken)
    if (fields.length === 0) return
    values.push(id, tenantId)
    this.db
      .prepare(
        `UPDATE claw_workflow SET ${fields.join(', ')} WHERE id = ? AND tenant_id = ? AND readonly = 0`
      )
      .run(...values)
  }

  delete(id: number, tenantId: number): void {
    this.db
      .prepare(
        `DELETE FROM claw_workflow WHERE id = ? AND tenant_id = ? AND readonly = 0`
      )
      .run(id, tenantId)
    this.db
      .prepare(
        `DELETE FROM claw_workflow_log WHERE workflow_id = ? AND tenant_id = ?`
      )
      .run(id, tenantId)
  }

  get(id: number, tenantId: number): ClawWorkflowRow | null {
    const row = this.db
      .prepare(`SELECT * FROM claw_workflow WHERE id = ? AND tenant_id = ?`)
      .get(id, tenantId) as WorkflowDbRow | undefined
    return row ? this.map(row) : null
  }

  getByName(
    name: string,
    tenantId: number,
    userId: number
  ): ClawWorkflowRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM claw_workflow WHERE name = ? AND tenant_id = ? AND user_id = ?`
      )
      .get(name, tenantId, userId) as WorkflowDbRow | undefined
    return row ? this.map(row) : null
  }

  getByTitle(
    title: string,
    tenantId: number,
    userId: number
  ): ClawWorkflowRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM claw_workflow WHERE title = ? AND tenant_id = ? AND user_id = ?`
      )
      .get(title, tenantId, userId) as WorkflowDbRow | undefined
    return row ? this.map(row) : null
  }

  findByHookToken(token: string): ClawWorkflowRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM claw_workflow WHERE hook_token = ? AND hook_enable = 1`
      )
      .get(token) as WorkflowDbRow | undefined
    return row ? this.map(row) : null
  }

  list(tenantId: number, userId: number): ClawWorkflowRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM claw_workflow WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC`
      )
      .all(tenantId, userId) as WorkflowDbRow[]
    return rows.map((row) => this.map(row))
  }

  /** List all enabled user workflows across all tenants (for scheduler use). */
  listAllEnabled(): ClawWorkflowRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM claw_workflow WHERE enable = 1 AND source = 'user' ORDER BY tenant_id, user_id`
      )
      .all() as WorkflowDbRow[]
    return rows.map((row) => this.map(row))
  }
}
