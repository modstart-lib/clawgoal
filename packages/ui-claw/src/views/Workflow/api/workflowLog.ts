import apiClient from '@/api/client'

export interface WorkflowLog {
  id: number
  workflowId: number
  workflowName: string
  name: string
  seqId: number
  status: 'running' | 'success' | 'failed' | 'cancelled' | 'paused'
  statusMsg: string
  startTime: number | null
  endTime: number | null
  createdAt: string
  updatedAt: string
}

export interface WorkflowLogDetail extends WorkflowLog {
  data: Record<string, any>
  logs: string
}

export const listWorkflowLogs = async (
  workflowId: number,
  filters?: { status?: string; dateStart?: string; dateEnd?: string }
): Promise<WorkflowLog[]> => {
  const res = await apiClient.post('/claw/workflowLog/list', {
    workflowId,
    ...filters,
  })
  return res.data.data?.records || []
}

export const getWorkflowLog = async (
  id: number
): Promise<WorkflowLogDetail> => {
  const res = await apiClient.post('/claw/workflowLog/get', { id })
  return res.data.data?.record
}

export const deleteWorkflowLog = async (id: number): Promise<void> => {
  await apiClient.post('/claw/workflowLog/delete', { id })
}

export const fetchWorkflowLogContent = async (
  id: number,
  startOffset: number
): Promise<{ content: string; done: boolean; total: number }> => {
  const res = await apiClient.post('/claw/workflowLog/logs', {
    id,
    startOffset,
  })
  return {
    content: res.data.data?.content || '',
    done: Boolean(res.data.data?.done),
    total: Number(res.data.data?.total || 0),
  }
}
