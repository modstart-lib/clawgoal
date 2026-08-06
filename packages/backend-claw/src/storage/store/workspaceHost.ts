export type WorkspaceHostStatus = 'online' | 'offline'

export interface WorkspaceHostRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  /** 唯一英文标识，如 "my-laptop" */
  name: string
  /** 显示名称 */
  title: string
  /** 连接凭证，工作主机通过 ?token=xxx 接入 WebSocket */
  token: string
  /** online | offline */
  status: string
  /** 最后活跃时间 */
  active_at: string | null
  /** 已发现的本地 Agent工具列表（JSON 字符串，如 [{name,title},...]），null=未同步 */
  ai_executors: string | null
  /** 工作主机操作系统平台，如 win32/darwin/linux */
  os_platform?: string | null
  /** 工作主机 CPU 架构，如 x64/arm64 */
  os_arch?: string | null
  /** 工作主机系统版本 */
  os_release?: string | null
  /** 图标配置 JSON（如 {"icon":"Target","color":"blue"}），由前端的 IconImageSelector 组件生成 */
  icon?: string | null
  /** 系统资源统计 JSON（cpu/memory/disk 使用情况），由工作主机客户端定期上报 */
  system_stats?: string | null
}

export interface AiExecutorInfo {
  name: string
  title: string
  /** Agent工具本身的可用状态（如是否已登录授权），由工作主机客户端上报 */
  status?: string
  /** 是否启用，由用户在界面上控制，工作主机数据同步时不会覆盖此字段 */
  enable?: boolean
  /** 执行器启动时上报的可用模型列表 */
  models?: AiExecutorModelInfo[]
}

export interface AiExecutorModelInfo {
  name: string
  title?: string
  /** 是否启用，由用户在界面上控制，工作主机数据同步时不会覆盖此字段 */
  enable?: boolean
}

export interface AddWorkspaceHostInput {
  tenantId: number
  userId: number
  title: string
  name?: string
  token?: string
  /** 图标配置对象 { icon, color }，由前端的 IconImageSelector 生成，存入 DB 前会被 JSON.stringify */
  icon?: any | null
}

export interface UpdateWorkspaceHostInput {
  title?: string
  token?: string
  /** 图标配置对象 { icon, color }，由前端的 IconImageSelector 生成，存入 DB 前会被 JSON.stringify */
  icon?: any | null
  aiExecutors?: AiExecutorInfo[] | null
}

export interface WorkspaceHostSystemInfoInput {
  osPlatform?: string | null
  osArch?: string | null
  osRelease?: string | null
  hostname?: string | null
  cpuModel?: string | null
  cpuCount?: number | null
  memoryTotal?: number | null
  memoryUsed?: number | null
  diskTotal?: number | null
  diskUsed?: number | null
}
