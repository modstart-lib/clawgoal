import type pino from 'pino'
import { config } from '../../../backend/src/config/index.js'
import { useLocale } from '../locale/index.js'
import { clawDb } from '../storage/store/index.js'
import type { WorkspaceHostRow } from '../storage/store/index.js'
import {
  createAcpLogProcessor,
  isAcpStreamProgressMessage,
} from '../util/acp.js'
import type { RunAiExecutorEvent } from '../websocket/workspaceHost.js'

export const LOCAL_WORKSPACE_HOST_ID = -1
export const LOCAL_WORKSPACE_HOST_NAME = 'local'
export const WORKSPACE_HOST_FILE_DIRECT_MAX_BYTES = 10 * 1024 * 1024
export const WORKSPACE_HOST_FILE_CHUNK_BYTES = 1024 * 1024

export type WorkspaceHostPlatform = NodeJS.Platform | string

export interface WorkspaceHostSystemInfo {
  hostname?: string
  platform?: WorkspaceHostPlatform
  type?: string
  release?: string
  arch?: string
}

export interface SendRunAiExecutorOpts {
  /** aiExecutor name */
  name: string
  prompt: string
  cwd?: string
  model?: string
  sessionContinueId?: string
  timeoutMs?: number
  tenantId?: number
  userId?: number
  /** 反问广播上下文（agent 聊天会话），用于外部 agent 反问时定位会话 */
  agentId?: number
  chatId?: number
  channelId?: number
  sessionId?: number
  /** agent 专属日志记录器，用于将 ACP-STDIO 通信记录同步写入 logs/session/ */
  agentLogger?: pino.Logger
}

export interface WorkspaceHostShellResult {
  output?: string
  exitCode?: number
  error?: string
}

export interface WorkspaceHostFileWriteStartResult {
  uploadId?: string
  success?: boolean
  error?: string
}

export interface WorkspaceHostFileWriteChunkResult {
  success?: boolean
  bytes?: number
  error?: string
}

export interface WorkspaceHostFileWriteFinishResult {
  success?: boolean
  size?: number
  sha256?: string
  error?: string
}

export interface WorkspaceHostFileStatResult {
  exists: boolean
  path: string
  type?: 'file' | 'directory' | 'other'
  size?: number
  mtimeMs?: number
  error?: string
}

export interface WorkspaceHostDirEntry {
  name: string
  path: string
  type: 'file' | 'directory' | 'other'
  size: number
  mtimeMs: number
}

export interface WorkspaceHostDirListResult {
  path: string
  entries?: WorkspaceHostDirEntry[]
  truncated?: boolean
  error?: string
}

export abstract class AbstractWorkspaceHostController {
  /** 返回当前工作主机的 WorkspaceHostRow（含已序列化的 Agent工具 JSON 字符串） */
  abstract getWorkspaceHostRow(
    tenantId: number,
    userId: number
  ): WorkspaceHostRow | Promise<WorkspaceHostRow>
  /**
   * 下发 runAiExecutor 任务。
   * 本机工作主机：直接异步调用 runAiExecutor()，通过 workspaceHostWs.emitSessionEvent() 注入事件流。
   * WS 工作主机：通过 socket.io 向远端 workspaceHost 发送 runAiExecutor 事件。
   * @returns true=任务已下发，false=无法下发（工作主机不在线）
   */
  abstract sendExecute(
    sessionId: string,
    opts: SendRunAiExecutorOpts
  ): boolean | Promise<boolean>
  async waitForSession(
    sessionId: string,
    onEvent: (event: RunAiExecutorEvent) => void,
    timeoutMs?: number
  ): Promise<void> {
    const { getClawWorkspaceHostWs } = await import('../index.js')
    const preprocessor = this.createRunAiExecutorEventPreprocessor(onEvent)
    try {
      await getClawWorkspaceHostWs().waitForSession(
        sessionId,
        (event) => preprocessor.input(event),
        timeoutMs
      )
    } finally {
      preprocessor.flush(sessionId)
    }
  }
  /** 请求重新同步 aiExecutor 列表 */
  abstract requestSync(
    tenantId: number,
    userId: number
  ): boolean | Promise<boolean>
  abstract getSystemInfo(): Promise<{ info?: string; error?: string }>
  abstract executeShell(
    command: string,
    cwd?: string,
    timeoutMs?: number
  ): Promise<WorkspaceHostShellResult>
  /** 判断文件是否存在 */
  abstract exists(filePath: string): Promise<boolean>
  abstract readFile(
    filePath: string,
    opts?: { startLine?: number; endLine?: number; maxLimits?: number }
  ): Promise<{ content?: string; error?: string }>
  abstract stat(filePath: string): Promise<WorkspaceHostFileStatResult>
  abstract listDir(
    dirPath: string,
    opts?: {
      recursive?: boolean
      maxDepth?: number
      include?: string
      limit?: number
    }
  ): Promise<WorkspaceHostDirListResult>
  abstract writeFile(
    filePath: string,
    content: string,
    append: boolean
  ): Promise<{ error?: string }>
  abstract writeFileStart(
    filePath: string,
    size: number,
    sha256: string,
    chunkSize: number
  ): Promise<WorkspaceHostFileWriteStartResult>
  abstract writeFileChunk(
    filePath: string,
    uploadId: string | undefined,
    offset: number,
    contentBase64: string,
    bytes: number
  ): Promise<WorkspaceHostFileWriteChunkResult>
  abstract writeFileFinish(
    filePath: string,
    uploadId: string | undefined,
    size: number,
    sha256: string
  ): Promise<WorkspaceHostFileWriteFinishResult>
  abstract grep(
    pattern: string,
    searchPath: string,
    opts?: { recursive?: boolean; ignoreCase?: boolean; include?: string }
  ): Promise<{ output?: string; error?: string }>

  protected createRunAiExecutorEventPreprocessor(
    onEvent: (event: RunAiExecutorEvent) => void
  ): {
    input(event: RunAiExecutorEvent): void
    flush(sessionId: string): void
  } {
    const acpLog = createAcpLogProcessor()
    let currentSessionId = ''
    let currentAiExecutorSessionId = ''
    acpLog.onOutput((packet) => {
      onEvent({
        type: 'log',
        sessionId: currentSessionId,
        ...(currentAiExecutorSessionId
          ? { aiExecutorSessionId: currentAiExecutorSessionId }
          : {}),
        log: packet as unknown as Record<string, unknown>,
      })
    })

    return {
      input(event: RunAiExecutorEvent): void {
        currentSessionId = event.sessionId
        const logSessionId = extractAiExecutorSessionIdFromLog(event.log)
        if (logSessionId) currentAiExecutorSessionId = logSessionId
        if (event.type !== 'log') {
          acpLog.flush()
          onEvent(
            event.aiExecutorSessionId || !currentAiExecutorSessionId
              ? event
              : {
                  ...event,
                  aiExecutorSessionId: currentAiExecutorSessionId,
                }
          )
          return
        }

        const progressMessage = runAiExecutorLogToProgressMessage(event.log)
        if (isAcpStreamProgressMessage(progressMessage)) {
          acpLog.input(progressMessage)
          return
        }

        acpLog.flush()
        onEvent(
          currentAiExecutorSessionId
            ? { ...event, aiExecutorSessionId: currentAiExecutorSessionId }
            : event
        )
      },
      flush(sessionId: string): void {
        currentSessionId = sessionId
        acpLog.flush()
      },
    }
  }
}

export type IWorkspaceHostController = AbstractWorkspaceHostController

export async function resolveWorkspaceHostController(
  tenantId: number,
  userId: number,
  workspaceHostName: string
): Promise<{
  row: WorkspaceHostRow
  controller: AbstractWorkspaceHostController
  error?: string
}> {
  const maybeId = Number(workspaceHostName)
  if (
    workspaceHostName === LOCAL_WORKSPACE_HOST_NAME ||
    maybeId === LOCAL_WORKSPACE_HOST_ID
  ) {
    return resolveWorkspaceHostControllerById(
      tenantId,
      userId,
      LOCAL_WORKSPACE_HOST_ID
    )
  }

  if (Number.isInteger(maybeId)) {
    return resolveWorkspaceHostControllerById(tenantId, userId, maybeId)
  }

  const row = clawDb.findWorkspaceHostByName(
    tenantId,
    userId,
    workspaceHostName
  )
  if (!row) {
    const { t: tW } = useLocale(config.lang)
    return {
      row: undefined as never,
      controller: undefined as never,
      error: tW('claw.workspaceHostNameNotFound').replace(
        '{name}',
        workspaceHostName
      ),
    }
  }
  return resolveWorkspaceHostControllerByRow(row)
}

export async function resolveWorkspaceHostControllerById(
  tenantId: number,
  userId: number,
  workspaceHostId: number
): Promise<{
  row: WorkspaceHostRow
  controller: AbstractWorkspaceHostController
  error?: string
}> {
  if (workspaceHostId === LOCAL_WORKSPACE_HOST_ID) {
    const { localWorkspaceHostController } =
      await import('./localController.js')
    const row = await localWorkspaceHostController.getWorkspaceHostRow(
      tenantId,
      userId
    )
    return { row, controller: localWorkspaceHostController }
  }

  const row = clawDb.findWorkspaceHostById(workspaceHostId)
  if (!row) {
    const { t: tW } = useLocale(config.lang)
    return {
      row: undefined as never,
      controller: undefined as never,
      error: tW('claw.workspaceHostNotFound').replace(
        '{id}',
        String(workspaceHostId)
      ),
    }
  }
  const locale = config.lang
  const { t: tW } = useLocale(locale)

  if (row.tenant_id !== tenantId || row.user_id !== userId) {
    return {
      row,
      controller: undefined as never,
      error: tW('claw.workspaceHostAccessDenied').replace(
        '{id}',
        String(workspaceHostId)
      ),
    }
  }
  return resolveWorkspaceHostControllerByRow(row)
}

async function resolveWorkspaceHostControllerByRow(
  row: WorkspaceHostRow
): Promise<{
  row: WorkspaceHostRow
  controller: AbstractWorkspaceHostController
  error?: string
}> {
  const { t: tW } = useLocale(config.lang)
  if (row.status !== 'online') {
    return {
      row,
      controller: undefined as never,
      error: tW('claw.workspaceHostOffline')
        .replace('{title}', row.title)
        .replace('{id}', String(row.id)),
    }
  }
  const { RemoteWorkspaceHostController } =
    await import('./remoteController.js')
  return { row, controller: new RemoteWorkspaceHostController(row.id) }
}

export type { RunAiExecutorEvent }

function runAiExecutorLogToProgressMessage(log?: Record<string, unknown>): {
  contentType?: string
  content?: string
  level?: string
  source?: string
  acpJsonRpc?: { direction: string; message: unknown }
  stageEvent?: {
    type: 'start' | 'end'
    kind?: string
    title: string
    path?: string
    command?: string
    success?: boolean
  }
} {
  if (!log) return {}
  if (isRawAcpJsonRpcPacket(log)) {
    return {
      contentType: 'acpJsonRpc',
      content: JSON.stringify(log),
      acpJsonRpc: {
        direction: log.direction as string,
        message: log.message,
      },
    }
  }
  return {
    contentType:
      typeof log.contentType === 'string' ? log.contentType : undefined,
    content: typeof log.content === 'string' ? log.content : undefined,
    level: typeof log.level === 'string' ? log.level : undefined,
    source: typeof log.source === 'string' ? log.source : undefined,
    stageEvent:
      log.stageEvent && typeof log.stageEvent === 'object'
        ? (log.stageEvent as {
            type: 'start' | 'end'
            kind?: string
            title: string
            path?: string
            command?: string
            success?: boolean
          })
        : undefined,
  }
}

function isRawAcpJsonRpcPacket(log: Record<string, unknown>): boolean {
  return (
    typeof log.direction === 'string' &&
    log.message !== null &&
    typeof log.message === 'object'
  )
}

function extractAiExecutorSessionIdFromLog(
  log?: Record<string, unknown>
): string | undefined {
  if (!log) return undefined
  const direct = pickSessionId(log)
  if (direct) return direct

  const message = asRecord(log.message)
  if (!message) return undefined
  return pickSessionId(asRecord(message.result)) ?? pickSessionId(message)
}

function pickSessionId(obj: Record<string, unknown> | undefined | null) {
  if (!obj) return undefined
  const value = obj.sessionId
  if (typeof value === 'string' && value.trim()) return value.trim()
  return pickSessionId(asRecord(obj.params))
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  return value as Record<string, unknown>
}
