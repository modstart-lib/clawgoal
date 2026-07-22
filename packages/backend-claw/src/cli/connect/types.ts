/**
 * 共享类型定义 — AI 执行器体系的全部接口和类型
 */

export interface AiExecutorInfo {
  name: string
  title: string
  status?: string
  models?: AiExecutorModelInfo[]
}

export interface AiExecutorModelInfo {
  name: string
  title?: string
  enable?: boolean
}

export interface ProgressMessage {
  level: 'log' | 'info' | 'warning' | 'error'
  source: 'stdout' | 'stderr'
  content: string
  stageEvent?: {
    type: 'start' | 'end'
    kind?: 'read' | 'edit' | 'run' | string
    title: string
    path?: string
    command?: string
    success?: boolean
  }
  contentType?: 'prompt' | 'think' | 'model' | 'acpJsonRpc'
  acpJsonRpc?: AcpJsonRpcPacket
}

export interface AcpJsonRpcPacket {
  direction: 'clientToAgent' | 'agentToClient'
  message: unknown
  truncated?: boolean
}

export interface RunExecutorOptions {
  name: string
  prompt: string
  cwd?: string
  sessionContinueId?: string
  model?: string
  onProgress?: (msg: ProgressMessage) => void
  /** ACP server base URL，仅对 acp:* AI 执行器有效 */
  acpBaseUrl?: string
  /** agent 专属日志记录器，用于将 ACP-STDIO 通信记录同步写入 logs/session/ */
  agentLogger?: import('pino').Logger
}
