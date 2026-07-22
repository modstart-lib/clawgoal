import apiClient from '@/api/client'

export interface Workflow {
  id: number
  name: string
  title: string
  description: string
  source: 'builtin' | 'user' | 'system'
  kind: 'agentWorkflow' | 'userWorkflow'
  readonly: boolean
  callable: boolean
  continuationOnly: boolean
  inputSchema: any[]
  outputSchema: any[]
  agentIds: number[]
  enable: boolean
  models: Record<string, any>
  data: Record<string, any>
  hookEnable: boolean
  hookToken: string
  createdAt: string
  updatedAt: string
}

export const listWorkflows = async (params?: {
  agentId?: number
  callableOnly?: boolean
  source?: 'builtin' | 'user'
}): Promise<Workflow[]> => {
  const res = await apiClient.post('/claw/workflow/list', params ?? {})
  return res.data.data?.records || []
}

export const getWorkflow = async (
  input:
    | number
    | {
        id?: number
        name?: string
        agentId?: number
      }
): Promise<Workflow> => {
  const params = typeof input === 'number' ? { id: input } : input
  const res = await apiClient.post('/claw/workflow/get', params)
  return res.data.data?.record
}

export const addWorkflow = async (data: {
  title: string
  name?: string
  description?: string
  inputSchema?: any[]
  outputSchema?: any[]
  agentIds?: number[]
  enable?: boolean
  models?: Record<string, any>
  data?: Record<string, any>
}): Promise<Workflow> => {
  const res = await apiClient.post('/claw/workflow/add', data)
  return res.data.data?.record
}

export const editWorkflow = async (data: {
  id: number
  title?: string
  name?: string
  description?: string
  inputSchema?: any[]
  outputSchema?: any[]
  agentIds?: number[]
  enable?: boolean
  models?: Record<string, any>
  data?: Record<string, any>
  hookEnable?: boolean
  hookToken?: string
}): Promise<Workflow> => {
  const res = await apiClient.post('/claw/workflow/edit', data)
  return res.data.data?.record
}

export const deleteWorkflow = async (id: number): Promise<void> => {
  await apiClient.post('/claw/workflow/delete', { id })
}

export const checkWorkflow = async (
  data: Record<string, any>
): Promise<{ valid: boolean; errors: string[] }> => {
  const res = await apiClient.post('/claw/workflow/check', { data })
  return res.data.data
}

export const runWorkflow = async (
  id: number,
  options?: {
    inputs?: Record<string, any>
    sessionId?: number
    agentId?: number
    stopNodeId?: string
    logId?: number
  }
): Promise<{ logId: number; status: string; summary: string }> => {
  const res = await apiClient.post('/claw/workflow/run', { id, ...options })
  return res.data.data
}

export const cancelWorkflow = async (
  logId: number
): Promise<{ cancelled: boolean }> => {
  const res = await apiClient.post('/claw/workflow/cancel', { logId })
  return res.data.data
}

export const resumeWorkflow = async (
  logId: number,
  choice: string
): Promise<{ logId: number }> => {
  const res = await apiClient.post('/claw/workflow/resume', { logId, choice })
  return res.data.data
}

export const listMcpToolsForWorkflow = async (data: {
  serverUrl: string
  authorization?: Record<string, any>
}): Promise<any[]> => {
  const res = await apiClient.post('/claw/workflow/mcpTools/list', data)
  return res.data.data?.tools || []
}
