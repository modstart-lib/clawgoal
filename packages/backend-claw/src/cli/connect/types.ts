/**
 * 共享类型定义 — Agent工具体系的全部接口和类型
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
  contentType?:
    | 'prompt'
    | 'think'
    | 'model'
    | 'output'
    | 'diff'
    | 'acpJsonRpc'
    | (string & {})
  acpJsonRpc?: AcpJsonRpcPacket
}

export interface AcpJsonRpcPacket {
  direction: 'clientToAgent' | 'agentToClient'
  message: unknown
  truncated?: boolean
}

/** 外部 agent 反问选项（来自 ACP requestPermission 的 options） */
export interface ExternalAskOption {
  optionId: string
  label: string
}

/** 外部 agent 反问请求 */
export interface ExternalAskRequest {
  /** 反问请求唯一 ID（用于用户回答时匹配） */
  askId: string
  question: string
  options: ExternalAskOption[]
}

export interface RunExecutorOptions {
  name: string
  prompt: string
  cwd?: string
  sessionContinueId?: string
  model?: string
  onProgress?: (msg: ProgressMessage) => void
  onSession?: (sessionId: string) => void
  /**
   * 外部 agent 反问回调：执行器遇到需要用户确认/回答的请求时调用，
   * 挂起等待用户回答，返回选中的 optionId。
   * 未提供时执行器自动批准（保持无反问行为）。
   */
  onAsk?: (req: ExternalAskRequest) => Promise<string>
  /** ACP server base URL，仅对 acp:* Agent工具有效 */
  acpBaseUrl?: string
  /** agent 专属日志记录器，用于将 ACP-STDIO 通信记录同步写入 logs/session/ */
  agentLogger?: import('pino').Logger
}
