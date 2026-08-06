import apiClient from './client'

export interface IconConfig {
  icon: string
  color: string
}

export interface AiExecutorInfo {
  name: string
  title: string
  /** Agent工具本身的可用状态（如是否已登录授权），由工作主机客户端上报 */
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
  /** JSON 字符串解析后的 Agent工具列表，null=未同步 */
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
