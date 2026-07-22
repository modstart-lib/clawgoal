import apiClient from './client'

export interface WorkflowInputField {
  name: string
  title: string
  dataType: 'string' | 'object' | 'array' | 'boolean'
  widget:
    | 'input'
    | 'textarea'
    | 'select'
    | 'multiSelect'
    | 'jsonEditor'
    | 'filePicker'
    | 'fileListPicker'
    | 'switch'
    | 'modelPromptEditor'
    | 'workspaceHostAiExecutor'
  required?: boolean
  description?: string
  defaultValue?: unknown
  option?: string
  options?: string[]
  agentFill?: boolean
}

export interface AgentWorkflowSettingRecord {
  workflowId: number
  workflowName: string
  workflowTitle: string
  workflowDescription: string
  source: 'builtin' | 'user' | 'system'
  kind: 'agentWorkflow' | 'userWorkflow'
  readonly: boolean
  callable: boolean
  continuationOnly: boolean
  inputSchema: WorkflowInputField[]
  models: Record<string, any>
  data: any
  enable: boolean
  presetInputs: Record<string, unknown>
  lockedInputs: string[]
  agentFillInputs: string[]
  modelOverrides: Record<string, any>
}

export async function listAgentWorkflowSettings(
  agentId: number
): Promise<AgentWorkflowSettingRecord[]> {
  const res = await apiClient.post('/claw/agentWorkflowSetting/list', {
    agentId,
  })
  return res.data.data?.records ?? []
}

export async function listAvailableAgentWorkflowSettings(
  agentId: number
): Promise<AgentWorkflowSettingRecord[]> {
  const res = await apiClient.post('/claw/agentWorkflowSetting/available', {
    agentId,
  })
  return res.data.data?.records ?? []
}

export async function addAgentWorkflowSetting(input: {
  agentId: number
  workflowName?: string
  workflowNames?: string[]
}): Promise<void> {
  await apiClient.post('/claw/agentWorkflowSetting/add', input)
}

export async function editAgentWorkflowSetting(input: {
  agentId: number
  workflowName: string
  enable?: boolean
  presetInputs?: Record<string, unknown>
  lockedInputs?: string[]
  agentFillInputs?: string[]
  modelOverrides?: Record<string, unknown>
}): Promise<void> {
  await apiClient.post('/claw/agentWorkflowSetting/edit', input)
}

export async function deleteAgentWorkflowSetting(input: {
  agentId: number
  workflowName: string
}): Promise<void> {
  await apiClient.post('/claw/agentWorkflowSetting/delete', input)
}

export async function testRunAgentWorkflowSetting(input: {
  agentId: number
  workflowName: string
  inputs?: Record<string, unknown>
}): Promise<{ logId: number; status: string; summary: string }> {
  const res = await apiClient.post('/claw/agentWorkflowSetting/testRun', input)
  return res.data.data
}
