import type { Database } from 'bun:sqlite'
import { safeJsonParse } from '../../../../../backend/src/utils/json.js'

export interface AgentWorkflowSettingRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  agent_id: number
  workflow_name: string
  enable: number
  preset_inputs: string
  locked_inputs: string
  agent_fill_inputs: string
  model_overrides: string
}

export class AgentWorkflowSettingStore {
  constructor(private readonly db: Database) {}

  list(
    tenantId: number,
    userId: number,
    agentId: number
  ): Array<
    AgentWorkflowSettingRow & {
      presetInputs: any
      lockedInputs: string[]
      agentFillInputs: string[]
      modelOverrides: Record<string, any>
    }
  > {
    const rows = this.db
      .prepare(
        `SELECT * FROM claw_agent_workflow_setting WHERE tenant_id = ? AND user_id = ? AND agent_id = ? ORDER BY id DESC`
      )
      .all(tenantId, userId, agentId) as AgentWorkflowSettingRow[]
    return rows.map((row) => ({
      ...row,
      presetInputs: safeJsonParse(
        row.preset_inputs,
        {},
        'agentWorkflowSetting.inputs'
      ),
      lockedInputs: safeJsonParse(
        row.locked_inputs,
        [],
        'agentWorkflowSetting.locked'
      ),
      agentFillInputs: safeJsonParse(
        row.agent_fill_inputs,
        [],
        'agentWorkflowSetting.agentFill'
      ),
      modelOverrides: safeJsonParse(
        row.model_overrides,
        {},
        'agentWorkflowSetting.models'
      ),
    }))
  }

  get(
    tenantId: number,
    userId: number,
    agentId: number,
    workflowName: string
  ):
    | (AgentWorkflowSettingRow & {
        presetInputs: any
        lockedInputs: string[]
        agentFillInputs: string[]
        modelOverrides: Record<string, any>
      })
    | null {
    const row = this.db
      .prepare(
        `SELECT * FROM claw_agent_workflow_setting WHERE tenant_id = ? AND user_id = ? AND agent_id = ? AND workflow_name = ?`
      )
      .get(tenantId, userId, agentId, workflowName) as
      | AgentWorkflowSettingRow
      | undefined
    if (!row) return null
    return {
      ...row,
      presetInputs: safeJsonParse(
        row.preset_inputs,
        {},
        'agentWorkflowSetting.inputs'
      ),
      lockedInputs: safeJsonParse(
        row.locked_inputs,
        [],
        'agentWorkflowSetting.locked'
      ),
      agentFillInputs: safeJsonParse(
        row.agent_fill_inputs,
        [],
        'agentWorkflowSetting.agentFill'
      ),
      modelOverrides: safeJsonParse(
        row.model_overrides,
        {},
        'agentWorkflowSetting.models'
      ),
    }
  }

  upsert(input: {
    tenantId: number
    userId: number
    agentId: number
    workflowName: string
    enable?: boolean
    presetInputs?: Record<string, unknown>
    lockedInputs?: string[]
    agentFillInputs?: string[]
    modelOverrides?: Record<string, unknown>
  }): void {
    this.db
      .prepare(
        `INSERT INTO claw_agent_workflow_setting
        (tenant_id, user_id, agent_id, workflow_name, enable, preset_inputs, locked_inputs, agent_fill_inputs, model_overrides)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(tenant_id, user_id, agent_id, workflow_name)
        DO UPDATE SET enable = excluded.enable,
          preset_inputs = excluded.preset_inputs,
          locked_inputs = excluded.locked_inputs,
          agent_fill_inputs = excluded.agent_fill_inputs,
          model_overrides = excluded.model_overrides`
      )
      .run(
        input.tenantId,
        input.userId,
        input.agentId,
        input.workflowName,
        input.enable === false ? 0 : 1,
        JSON.stringify(input.presetInputs ?? {}),
        JSON.stringify(input.lockedInputs ?? []),
        JSON.stringify(input.agentFillInputs ?? []),
        JSON.stringify(input.modelOverrides ?? {})
      )
  }

  delete(input: {
    tenantId: number
    userId: number
    agentId: number
    workflowName: string
  }): void {
    this.db
      .prepare(
        `DELETE FROM claw_agent_workflow_setting
        WHERE tenant_id = ? AND user_id = ? AND agent_id = ? AND workflow_name = ?`
      )
      .run(input.tenantId, input.userId, input.agentId, input.workflowName)
  }
}
