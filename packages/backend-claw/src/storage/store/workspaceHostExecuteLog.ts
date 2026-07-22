export type WorkspaceHostExecuteLogStatus = 'running' | 'success' | 'fail'

export interface WorkspaceHostExecuteLogRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  workspace_host_id: number
  workspace_host_name: string | null
  workspace_host_title: string | null
  ai_executor_name: string
  ai_executor_title: string | null
  model: string | null
  cwd: string | null
  session_id: string | null
  prompt_len: number | null
  status: WorkspaceHostExecuteLogStatus
  result_msg: string | null
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
}

export interface AddWorkspaceHostExecuteLogInput {
  tenantId: number
  userId: number
  workspaceHostId: number
  workspaceHostName?: string
  workspaceHostTitle?: string
  aiExecutorName: string
  aiExecutorTitle?: string
  model?: string
  cwd?: string
  sessionId?: string
  promptLen?: number
}

export interface UpdateWorkspaceHostExecuteLogInput {
  status: WorkspaceHostExecuteLogStatus
  resultMsg?: string
  finishedAt?: string
  durationMs?: number
}

export interface PaginateExecuteLogInput {
  tenantId: number
  userId: number
  page: number
  pageSize: number
  keyword?: string
  status?: WorkspaceHostExecuteLogStatus
  workspaceHostId?: number
}
