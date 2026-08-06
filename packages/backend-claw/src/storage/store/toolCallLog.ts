export interface ToolCallLogRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  agent_id: number
  session_id: number
  task_id: number | null
  tool_name: string
  tool_call_id: string
  args: string
  result: string | null
  success: number
  source: string
  meta_json: string | null
  started_at: string
  finished_at: string | null
  duration_ms: number
}

export interface AddToolCallLogInput {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  taskId?: number
  toolName: string
  toolCallId: string
  args: string
  result?: string
  success: boolean
  /** Origin source, for example workflow. Kept separate from model-visible result. */
  source?: string
  meta: Record<string, any>
  startedAt: string
  finishedAt: string
  durationMs: number
}

export interface PaginateToolCallLogInput {
  tenantId: number
  userId: number
  page: number
  pageSize: number
  keyword?: string
  toolName?: string
  agentId?: number
  sessionId?: number
  success?: number
}
