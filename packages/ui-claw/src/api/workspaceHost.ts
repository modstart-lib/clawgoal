import apiClient from './client'

export interface IconConfig {
  icon: string
  color: string
}

export interface AiExecutorInfo {
  name: string
  title: string
  /** AI 执行器本身的可用状态（如是否已登录授权），由工作主机客户端上报 */
  status?: string
  /** 是否启用，由用户在界面上控制 */
  enable?: boolean
  models?: AiExecutorModelInfo[]
}

export interface AiExecutorModelInfo {
  name: string
  title?: string
  enable?: boolean
}

export interface WorkspaceHostSystemStats {
  hostname?: string
  cpuModel?: string
  cpuCount?: number
  memoryTotal?: number
  memoryUsed?: number
  diskTotal?: number
  diskUsed?: number
}

export interface WorkspaceHostRow {
  id: number
  created_at: string
  updated_at: string
  name: string
  title: string
  token: string
  status: string
  active_at: string | null
  os_platform?: string | null
  os_arch?: string | null
  os_release?: string | null
  /** JSON 字符串解析后的 AI 执行器列表，null=未同步 */
  aiExecutors: AiExecutorInfo[] | null
  /** 图标配置 { icon, color } */
  icon?: IconConfig | null
  /** 系统资源统计（CPU/内存/磁盘），由工作主机客户端定期上报 */
  systemStats?: WorkspaceHostSystemStats | null
}

export const getWorkspaceHostList = async (): Promise<WorkspaceHostRow[]> => {
  const res = await apiClient.post('/claw/workspaceHost/list')
  return res.data.data || []
}

export const addWorkspaceHost = async (data: {
  title: string
  icon?: IconConfig | null
}): Promise<WorkspaceHostRow> => {
  const res = await apiClient.post('/claw/workspaceHost/add', data)
  return res.data.data
}

export const updateWorkspaceHost = async (data: {
  id: number
  title?: string
  icon?: IconConfig | null
}): Promise<WorkspaceHostRow> => {
  const res = await apiClient.post('/claw/workspaceHost/edit', data)
  return res.data.data
}

export const deleteWorkspaceHost = async (id: number): Promise<void> => {
  await apiClient.post('/claw/workspaceHost/delete', { id })
}

export const resetWorkspaceHostToken = async (
  id: number
): Promise<WorkspaceHostRow> => {
  const res = await apiClient.post('/claw/workspaceHost/resetToken', { id })
  return res.data.data
}

export const setAiExecutorEnable = async (data: {
  id: number
  name: string
  enable: boolean
}): Promise<WorkspaceHostRow> => {
  const res = await apiClient.post(
    '/claw/workspaceHost/aiExecutor/setEnable',
    data
  )
  return res.data.data
}

export const setAiExecutorModelEnable = async (data: {
  id: number
  name: string
  model: string
  enable: boolean
}): Promise<WorkspaceHostRow> => {
  const res = await apiClient.post(
    '/claw/workspaceHost/aiExecutor/model/setEnable',
    data
  )
  return res.data.data
}

export const requestWorkspaceHostSync = async (
  id: number
): Promise<{ sent: boolean }> => {
  const res = await apiClient.post('/claw/workspaceHost/requestSync', { id })
  return res.data.data
}

// ─── WorkspaceHost Execute Log ────────────────────────────────────────────

export interface WorkspaceHostExecuteLogRow {
  id: number
  created_at: string
  updated_at: string
  workspace_host_id: number
  workspace_host_name: string | null
  workspace_host_title: string | null
  ai_executor_name: string
  ai_executor_title: string | null
  model: string | null
  cwd: string | null
  session_id: string | null
  prompt_len: number | null
  status: 'running' | 'success' | 'fail'
  result_msg: string | null
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
}

export interface PaginateExecuteLogResult {
  records: WorkspaceHostExecuteLogRow[]
  total: number
}

export const paginateExecuteLogs = async (data: {
  page: number
  pageSize: number
  keyword?: string
  status?: string
  workspaceHostId?: number
}): Promise<PaginateExecuteLogResult> => {
  const res = await apiClient.post(
    '/claw/workspaceHost/executeLog/paginate',
    data
  )
  return res.data.data
}

export const getExecuteLogDetail = async (
  id: number
): Promise<{
  record: WorkspaceHostExecuteLogRow
  logLines: Record<string, unknown>[] | null
  fileSize: number | null
}> => {
  const res = await apiClient.post('/claw/workspaceHost/executeLog/get', { id })
  return res.data.data
}

export const deleteExecuteLog = async (id: number): Promise<void> => {
  await apiClient.post('/claw/workspaceHost/executeLog/delete', { id })
}
