/**
 * WorkspaceHost WebSocket Service
 * Path: /api/websocket/workspaceHost
 *
 * 让工作主机（远端设备，如安装了 opencode / claudeCode 的电脑）通过 token 接入，
 * 实现双向通信：服务端可通过此 WebSocket 向工作主机下发 AI 执行器任务。
 *
 * 协议（socket.io 事件驱动，公共字段：id、timestamp）：
 *
 *   Client → Server:
 *     ping              {}                            心跳
 *     syncAiExecutor        { aiExecutors:[{name,title,models},...] }   上报本地可用工具
 *     runAiExecutorStarted     { sessionId }
 *     runAiExecutorProgress    { sessionId, progressType, message?, level?, source?, fileOp?, filePath?, fileSuccess? }
 *       progressType values:
 *         prompt    — 发送给 aiExecutor 的完整提示词
 *         think     — 模型思考链内容（<think>...</think>）
 *         message   — 流式输出的普通文本内容
 *         fileRead  — 文件读取操作（fileOp=start/end）
 *         fileWrite — 文件写入操作（fileOp=start/end）
 *         command   — 命令执行操作（fileOp=start/end）
 *         diff      — 执行完成后的 git diff HEAD 内容
 *         acpJsonRpc — ACP stdio JSON-RPC packet
 *         other     — 其他未分类消息
 *     runAiExecutorSuccess     { sessionId, message }
 *     runAiExecutorFail        { sessionId, message }
 *
 *   Server → Client:
 *     connected         { workspaceHostId, title }
 *     pong              {}
 *     syncAiExecutor        {}                          请求上报本地工具列表
 *     runAiExecutor          { sessionId, name, prompt, model? }
 */

import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { randomUUID } from 'node:crypto'
import EventEmitter from 'events'
import { type Socket, Server } from 'socket.io'
import type {
  AiExecutorInfo,
  WorkspaceHostSystemInfoInput,
} from '../storage/store/index.js'
import { clawDb } from '../storage/store/index.js'
import { BaseWebsocketService } from '../../../backend/src/websocket/base.js'
import { config } from '../../../backend/src/config/index.js'
import { useLocale } from '../locale/index.js'
import { eventBus } from '../event/eventBus.js'
import { createLogger } from '../kernel/logger.js'
import type {
  WorkspaceHostDirListResult,
  WorkspaceHostFileStatResult,
} from '../workspaceHost/controller.js'

const logger = createLogger('ws-workspace-host')
const { t: tW } = useLocale(config.lang)

export interface RunAiExecutorEvent {
  type: 'started' | 'progress' | 'success' | 'fail'
  sessionId: string
  message?: string
  /** progress 子类型（仅 type=progress 时有值） */
  progressType?:
    | 'message'
    | 'fileRead'
    | 'fileWrite'
    | 'command'
    | 'think'
    | 'prompt'
    | 'other'
    | 'diff'
    | 'model'
    | 'acpJsonRpc'
  /** 消息级别（仅 progressType=message 时有值） */
  level?: 'log' | 'info' | 'warning' | 'error'
  /** 消息来源（仅 progressType=message 时有值） */
  source?: 'stdout' | 'stderr'
  /** 文件操作阶段（仅 progressType=fileRead/fileWrite 时有值） */
  fileOp?: 'start' | 'end'
  /** 操作文件路径（仅 progressType=fileRead/fileWrite 时有值） */
  filePath?: string
  /** 文件操作是否成功（仅 progressType=fileRead/fileWrite 且 fileOp=end 时有值） */
  fileSuccess?: boolean
}

export class WorkspaceHostWebsocketService extends BaseWebsocketService {
  private io!: Server
  /** workspaceHostId → socketId */
  private workspaceHostSocket = new Map<number, string>()
  /** socketId → workspaceHostId */
  private socketWorkspaceHost = new Map<string, number>()
  /** session events emitter */
  private readonly sessionEmitter = new EventEmitter()
  private readonly sessionWorkspaceHost = new Map<string, number>()
  private readonly sessionFinalEvent = new Map<string, RunAiExecutorEvent>()
  private readonly sessionFinalEventTimer = new Map<
    string,
    ReturnType<typeof setTimeout>
  >()

  constructor() {
    super('workspaceHost')
    this.sessionEmitter.setMaxListeners(100)
  }

  initialize(httpServer: any): void {
    this.io = this.createServer(
      httpServer,
      '/api/websocket/workspaceHost',
      this.handleConnection
    )
    logger.info(
      'WorkspaceHostWebSocket initialized at /api/websocket/workspaceHost'
    )
  }

  private handleConnection = (socket: Socket): void => {
    const handshakeAuth = socket.handshake.auth as {
      token?: string
      systemInfo?: WorkspaceHostSystemInfoInput
    }
    if (handshakeAuth?.token) {
      this.authenticateWorkspaceHost(socket, handshakeAuth)
      return
    }

    socket.once('auth', (data) => {
      this.authenticateWorkspaceHost(socket, data)
    })
  }

  private authenticateWorkspaceHost(
    socket: Socket,
    data: { token?: string; systemInfo?: WorkspaceHostSystemInfoInput }
  ): void {
    if (this.socketWorkspaceHost.has(socket.id)) return

    const token = data?.token
    if (!token || typeof token !== 'string') {
      logger.warn(
        `WorkspaceHost auth rejected: missing token (socketId=${socket.id})`
      )
      socket.disconnect(true)
      return
    }

    const workspaceHost = clawDb.findWorkspaceHostByToken(token)
    if (!workspaceHost) {
      logger.warn(
        `WorkspaceHost auth rejected: invalid token (socketId=${socket.id})`
      )
      socket.disconnect(true)
      return
    }

    socket.emit('authSuccess', {})

    const workspaceHostId = workspaceHost.id
    logger.info(
      `WorkspaceHost auth success: id=${workspaceHostId} title="${workspaceHost.title}" socketId=${socket.id}`
    )

    // 如果同一个 workspaceHost 已有旧连接，断开旧连接
    const oldSocketId = this.workspaceHostSocket.get(workspaceHostId)
    if (oldSocketId && oldSocketId !== socket.id) {
      const oldSocket = this.io.sockets.sockets.get(oldSocketId)
      oldSocket?.disconnect(true)
    }

    this.workspaceHostSocket.set(workspaceHostId, socket.id)
    this.socketWorkspaceHost.set(socket.id, workspaceHostId)
    this.trackConnection(socket.id)

    clawDb.setWorkspaceHostStatus(workspaceHostId, 'online')
    clawDb.setWorkspaceHostSystemInfo(workspaceHostId, data.systemInfo ?? {})
    eventBus.emit('claw:workspaceHost:connected', {
      workspaceHostId,
      workspaceHostTitle: workspaceHost.title,
    })

    socket.emit('connected', {
      workspaceHostId,
      title: workspaceHost.title,
    })

    // 连接后立即请求 aiExecutor 列表
    socket.emit('syncAiExecutor', {})

    // ── 心跳 ─────────────────────────────────────────────────────────────
    socket.on(
      'ping',
      (data?: { systemInfo?: WorkspaceHostSystemInfoInput }) => {
        logger.info(
          `Ping received: workspaceHostId=${workspaceHostId} socketId=${socket.id}`
        )
        clawDb.setWorkspaceHostStatus(workspaceHostId, 'online')
        if (data?.systemInfo) {
          clawDb.setWorkspaceHostSystemInfo(workspaceHostId, data.systemInfo)
        }
        socket.emit('pong', {})
      }
    )

    socket.on(
      'systemInfoReport',
      (report: { systemInfo?: WorkspaceHostSystemInfoInput }) => {
        logger.info(
          `SystemInfoReport received: workspaceHostId=${workspaceHostId} socketId=${socket.id}`
        )
        clawDb.setWorkspaceHostSystemInfo(
          workspaceHostId,
          report?.systemInfo ?? {}
        )
      }
    )

    // ── aiExecutor 列表同步 ────────────────────────────────────────────────────────
    socket.on('syncAiExecutor', (data: { aiExecutors?: AiExecutorInfo[] }) => {
      const incoming: AiExecutorInfo[] = Array.isArray(data?.aiExecutors)
        ? data.aiExecutors.filter(
            (c): c is AiExecutorInfo => !!(c?.name && c?.title)
          )
        : []

      // 保留已有的 enable/model enable 设置，不被远端数据覆盖
      const existingRow = clawDb.findWorkspaceHostById(workspaceHostId)
      const existingEnableMap: Record<string, boolean> = {}
      const existingModelEnableMap: Record<string, Record<string, boolean>> = {}
      if (existingRow?.ai_executors) {
        const existingList: AiExecutorInfo[] = safeJsonParse(
          existingRow.ai_executors,
          [],
          'websocket.workspaceHost.aiExecutors'
        )
        for (const e of existingList) {
          existingEnableMap[e.name] = e.enable !== false
          const modelMap: Record<string, boolean> = {}
          for (const model of e.models ?? []) {
            modelMap[model.name] = model.enable !== false
          }
          existingModelEnableMap[e.name] = modelMap
        }
      }

      const merged: AiExecutorInfo[] = incoming.map((e) => ({
        name: e.name,
        title: e.title,
        status: e.status,
        models: mergeAiExecutorModels(e.models, existingModelEnableMap[e.name]),
        enable:
          existingEnableMap[e.name] !== undefined
            ? existingEnableMap[e.name]
            : true,
      }))

      logger.info(
        `WorkspaceHost id=${workspaceHostId} reported ${merged.length} aiExecutor(s): ${merged.map((c) => c.name).join(', ')}`
      )
      clawDb.setWorkspaceHostAiExecutors(workspaceHostId, merged)
      eventBus.emit('claw:workspaceHost:aiExecutorsChanged', {
        workspaceHostId,
        workspaceHostTitle: workspaceHost.title,
      })
    })

    // ── runAiExecutor 生命周期事件 ─────────────────────────────────────────────
    socket.on('runAiExecutorStarted', (data: { sessionId: string }) => {
      logger.debug(
        `AiExecutor started: sessionId=${data?.sessionId} workspaceHostId=${workspaceHostId}`
      )
      this.sessionWorkspaceHost.set(data?.sessionId, workspaceHostId)
      this.emitRunAiExecutorEvent({
        type: 'started',
        sessionId: data?.sessionId,
      })
    })

    socket.on(
      'runAiExecutorProgress',
      (data: {
        sessionId: string
        progressType?: string
        message?: string
        level?: string
        source?: string
        fileOp?: string
        filePath?: string
        fileSuccess?: boolean
      }) => {
        const progressType = (data?.progressType ??
          'other') as RunAiExecutorEvent['progressType']
        const progressSummary = `AiExecutor progress [${progressType}]: sessionId=${data?.sessionId} — ${(data?.message ?? data?.filePath ?? '').slice(0, 200)}`
        if (progressType === 'acpJsonRpc' || progressType === 'think') {
          logger.debug(progressSummary)
        } else {
          logger.info(progressSummary)
        }
        this.emitRunAiExecutorEvent({
          type: 'progress',
          sessionId: data?.sessionId,
          progressType,
          message: data?.message,
          level: (data?.level as RunAiExecutorEvent['level']) ?? 'log',
          source: (data?.source as RunAiExecutorEvent['source']) ?? 'stdout',
          fileOp: data?.fileOp as RunAiExecutorEvent['fileOp'],
          filePath: data?.filePath,
          fileSuccess: data?.fileSuccess,
        })
      }
    )

    socket.on(
      'runAiExecutorSuccess',
      (data: { sessionId: string; message?: string }) => {
        logger.info(`AiExecutor success: sessionId=${data?.sessionId}`)
        this.emitRunAiExecutorEvent({
          type: 'success',
          sessionId: data?.sessionId,
          message: data?.message,
        })
      }
    )

    socket.on(
      'runAiExecutorFail',
      (data: { sessionId: string; message?: string }) => {
        logger.warn(
          `AiExecutor fail: sessionId=${data?.sessionId} message=${data?.message}`
        )
        this.emitRunAiExecutorEvent({
          type: 'fail',
          sessionId: data?.sessionId,
          message: data?.message,
        })
      }
    )

    // ── systemInfo 响应 ────────────────────────────────────────────────────
    socket.on(
      'systemInfoResult',
      (data: { requestId: string; info?: string; error?: string }) => {
        logger.info(
          `SystemInfoResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} hasInfo=${!!data?.info} hasError=${!!data?.error}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    // ── shell 响应 ─────────────────────────────────────────────────────────
    socket.on(
      'shellResult',
      (data: {
        requestId: string
        output?: string
        exitCode?: number
        error?: string
      }) => {
        logger.info(
          `ShellResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} exitCode=${data?.exitCode} outputLen=${(data?.output ?? '').length} hasError=${!!data?.error}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    // ── fileRead 响应 ──────────────────────────────────────────────────────
    socket.on(
      'fileReadResult',
      (data: { requestId: string; content?: string; error?: string }) => {
        logger.info(
          `FileReadResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} contentLen=${(data?.content ?? '').length} hasError=${!!data?.error}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on(
      'fileStatResult',
      (data: { requestId: string } & WorkspaceHostFileStatResult) => {
        logger.info(
          `FileStatResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} exists=${data?.exists} type=${data?.type ?? '-'} size=${data?.size ?? '-'}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on(
      'dirListResult',
      (data: { requestId: string } & WorkspaceHostDirListResult) => {
        logger.info(
          `DirListResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} entries=${(data?.entries ?? []).length} truncated=${data?.truncated}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    // ── fileWrite 响应 ─────────────────────────────────────────────────────
    socket.on(
      'fileWriteResult',
      (data: { requestId: string; error?: string }) => {
        logger.info(
          `FileWriteResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} hasError=${!!data?.error}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on(
      'fileWriteStartResult',
      (data: {
        requestId: string
        uploadId?: string
        success?: boolean
        error?: string
      }) => {
        logger.info(
          `FileWriteStartResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} success=${data?.success}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on(
      'fileWriteChunkResult',
      (data: {
        requestId: string
        success?: boolean
        bytes?: number
        error?: string
      }) => {
        logger.info(
          `FileWriteChunkResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} success=${data?.success} bytes=${data?.bytes}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on(
      'fileWriteFinishResult',
      (data: {
        requestId: string
        success?: boolean
        size?: number
        sha256?: string
        error?: string
      }) => {
        logger.info(
          `FileWriteFinishResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} success=${data?.success} size=${data?.size}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    // ── grep 响应 ──────────────────────────────────────────────────────────
    socket.on(
      'grepResult',
      (data: { requestId: string; output?: string; error?: string }) => {
        logger.info(
          `GrepResult: workspaceHostId=${workspaceHostId} requestId=${data?.requestId} outputLen=${(data?.output ?? '').length} hasError=${!!data?.error}`
        )
        this.sessionEmitter.emit(`req:${data?.requestId}`, data)
      }
    )

    socket.on('disconnect', () => {
      this._handleDisconnect(socket.id)
    })
  }

  private _handleDisconnect(socketId: string): void {
    const workspaceHostId = this.socketWorkspaceHost.get(socketId)
    if (workspaceHostId === undefined) return

    logger.info(
      `WorkspaceHost disconnected: id=${workspaceHostId} socketId=${socketId}`
    )
    this.socketWorkspaceHost.delete(socketId)
    this.workspaceHostSocket.delete(workspaceHostId)
    this.untrackConnection(socketId)

    clawDb.setWorkspaceHostStatus(workspaceHostId, 'offline')
    this.failWorkspaceHostSessions(
      workspaceHostId,
      tW('claw.workspaceHostDisconnectedBefore')
    )
    const disconnectedWorkspaceHost =
      clawDb.findWorkspaceHostById(workspaceHostId)
    if (disconnectedWorkspaceHost) {
      eventBus.emit('claw:workspaceHost:disconnected', {
        workspaceHostId,
        workspaceHostTitle: disconnectedWorkspaceHost.title,
      })
    }
  }

  /** 向指定 workspaceHost 下发 runAiExecutor 任务 */
  sendExecute(
    workspaceHostId: number,
    payload: {
      sessionId: string
      name: string
      prompt: string
      model?: string
      sessionContinueId?: string
      cwd?: string
    }
  ): boolean {
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `sendExecute failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return false
    }
    logger.info(
      `sendExecute: workspaceHostId=${workspaceHostId} sessionId=${payload.sessionId} name=${payload.name} model=${payload.model ?? '-'} cwd=${payload.cwd ?? '-'} promptLen=${(payload.prompt ?? '').length}`
    )
    this.sessionWorkspaceHost.set(payload.sessionId, workspaceHostId)
    this.io.to(socketId).emit('runAiExecutor', payload)
    return true
  }

  /** 请求指定 workspaceHost 重新上报 aiExecutor 列表 */
  requestSync(workspaceHostId: number): boolean {
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) return false
    this.io.to(socketId).emit('syncAiExecutor', {})
    return true
  }

  /**
   * 监听某个 session 的事件流，直到 success 或 fail。
   * @param sessionId  会话 ID
   * @param onEvent    每个事件的回调
   * @param timeoutMs  超时毫秒数（默认 5min）
   */
  waitForSession(
    sessionId: string,
    onEvent: (event: RunAiExecutorEvent) => void,
    timeoutMs = 5 * 60_000
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const key = `session:${sessionId}`
      let timer: ReturnType<typeof setTimeout> | null = null

      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        this.sessionEmitter.removeListener(key, handler)
      }

      // eslint-disable-next-line prefer-const
      let handler: (event: RunAiExecutorEvent) => void
      handler = (event: RunAiExecutorEvent) => {
        onEvent(event)
        if (event.type === 'success' || event.type === 'fail') {
          cleanup()
          if (event.type === 'success') resolve()
          else reject(new Error(event.message ?? 'AiExecutor run failed'))
        }
      }

      this.sessionEmitter.on(key, handler)

      const finalEvent = this.sessionFinalEvent.get(sessionId)
      if (finalEvent) {
        setImmediate(() => handler(finalEvent))
      }

      timer = setTimeout(() => {
        cleanup()
        reject(new Error(`Session ${sessionId} timed out`))
      }, timeoutMs)
    })
  }

  /** 向指定 workspaceHost 发送通用消息（供服务端其他模块调用） */
  sendToWorkspaceHost(
    workspaceHostId: number,
    event: string,
    data: unknown
  ): boolean {
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) return false
    this.io.to(socketId).emit(event, data)
    return true
  }

  /**
   * 向指定 session 的事件监听器注入一个事件（供 LocalWorkspaceHostController 使用）
   * 本机执行时，直接通过此方法将 runAiExecutor() 的进度注入到 waitForSession() 的回调中
   */
  emitSessionEvent(_sessionId: string, event: RunAiExecutorEvent): void {
    this.emitRunAiExecutorEvent(event)
  }

  private emitRunAiExecutorEvent(event: RunAiExecutorEvent): void {
    if (!event.sessionId) return
    if (event.type === 'success' || event.type === 'fail') {
      this.sessionWorkspaceHost.delete(event.sessionId)
      this.setSessionFinalEvent(event)
    }
    this.sessionEmitter.emit(`session:${event.sessionId}`, event)
  }

  private setSessionFinalEvent(event: RunAiExecutorEvent): void {
    const oldTimer = this.sessionFinalEventTimer.get(event.sessionId)
    if (oldTimer) clearTimeout(oldTimer)
    this.sessionFinalEvent.set(event.sessionId, event)
    const timer = setTimeout(() => {
      this.sessionFinalEvent.delete(event.sessionId)
      this.sessionFinalEventTimer.delete(event.sessionId)
    }, 10 * 60_000)
    timer.unref?.()
    this.sessionFinalEventTimer.set(event.sessionId, timer)
  }

  private failWorkspaceHostSessions(workspaceHostId: number, message: string) {
    for (const [sessionId, hostId] of this.sessionWorkspaceHost.entries()) {
      if (hostId !== workspaceHostId) continue
      this.emitRunAiExecutorEvent({
        type: 'fail',
        sessionId,
        message,
      })
    }
  }

  /** 检查指定 workspaceHost 是否在线 */
  isOnline(workspaceHostId: number): boolean {
    return this.workspaceHostSocket.has(workspaceHostId)
  }

  disconnectWorkspaceHost(workspaceHostId: number): boolean {
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) return false
    this.io.sockets.sockets.get(socketId)?.disconnect(true)
    return true
  }

  /** 向指定工作主机请求系统信息，等待响应 */
  async requestSystemInfo(
    workspaceHostId: number,
    timeoutMs = 15_000
  ): Promise<{ info?: string; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestSystemInfo failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestSystemInfo: workspaceHostId=${workspaceHostId} requestId=${requestId}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: { info?: string; error?: string }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('systemInfoRequest', { requestId })
    })
  }

  /** 向指定工作主机发送 shell 命令，等待响应 */
  async requestShell(
    workspaceHostId: number,
    command: string,
    cwd: string | undefined,
    timeoutMs = 60_000
  ): Promise<{ output?: string; exitCode?: number; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestShell failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestShell: workspaceHostId=${workspaceHostId} requestId=${requestId} command=${command.slice(0, 200)} cwd=${cwd ?? '-'}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: {
        output?: string
        exitCode?: number
        error?: string
      }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io
        .to(socketId)
        .emit('shellRequest', { requestId, command, cwd, timeoutMs })
    })
  }

  /** 向指定工作主机请求读取文件内容 */
  async requestFileRead(
    workspaceHostId: number,
    path: string,
    opts: { startLine?: number; endLine?: number; maxLimits?: number } = {},
    timeoutMs = 30_000
  ): Promise<{ content?: string; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileRead failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestFileRead: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} startLine=${opts.startLine ?? '-'} endLine=${opts.endLine ?? '-'}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: { content?: string; error?: string }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('fileReadRequest', { requestId, path, ...opts })
    })
  }

  async requestFileStat(
    workspaceHostId: number,
    path: string,
    timeoutMs = 15_000
  ): Promise<WorkspaceHostFileStatResult> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileStat failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return {
        exists: false,
        path,
        error: tW('claw.workspaceHostOfflineBrief'),
      }
    }

    logger.info(
      `requestFileStat: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ exists: false, path, error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: WorkspaceHostFileStatResult) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('fileStatRequest', { requestId, path })
    })
  }

  async requestDirList(
    workspaceHostId: number,
    path: string,
    opts: {
      recursive?: boolean
      maxDepth?: number
      include?: string
      limit?: number
    } = {},
    timeoutMs = 30_000
  ): Promise<WorkspaceHostDirListResult> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestDirList failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { path, error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestDirList: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} recursive=${opts.recursive ?? false} maxDepth=${opts.maxDepth ?? 1}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ path, error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: WorkspaceHostDirListResult) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('dirListRequest', { requestId, path, ...opts })
    })
  }

  /** 向指定工作主机请求写入文件内容 */
  async requestFileWrite(
    workspaceHostId: number,
    path: string,
    content: string,
    append: boolean,
    timeoutMs = 30_000
  ): Promise<{ error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileWrite failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestFileWrite: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} append=${append} contentLen=${content.length}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: { error?: string }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io
        .to(socketId)
        .emit('fileWriteRequest', { requestId, path, content, append })
    })
  }

  async requestFileWriteStart(
    workspaceHostId: number,
    path: string,
    size: number,
    sha256: string,
    chunkSize: number,
    timeoutMs = 30_000
  ): Promise<{ uploadId?: string; success?: boolean; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileWriteStart failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestFileWriteStart: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} size=${size} sha256=${sha256.slice(0, 16) + '...'} chunkSize=${chunkSize}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: {
        uploadId?: string
        success?: boolean
        error?: string
      }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('fileWriteStartRequest', {
        requestId,
        path,
        size,
        sha256,
        chunkSize,
      })
    })
  }

  async requestFileWriteChunk(
    workspaceHostId: number,
    path: string,
    uploadId: string | undefined,
    offset: number,
    contentBase64: string,
    bytes: number,
    timeoutMs = 30_000
  ): Promise<{ success?: boolean; bytes?: number; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileWriteChunk failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestFileWriteChunk: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} offset=${offset} bytes=${bytes}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: {
        success?: boolean
        bytes?: number
        error?: string
      }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('fileWriteChunkRequest', {
        requestId,
        uploadId,
        path,
        offset,
        contentBase64,
        bytes,
      })
    })
  }

  async requestFileWriteFinish(
    workspaceHostId: number,
    path: string,
    uploadId: string | undefined,
    size: number,
    sha256: string,
    timeoutMs = 30_000
  ): Promise<{
    success?: boolean
    size?: number
    sha256?: string
    error?: string
  }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestFileWriteFinish failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestFileWriteFinish: workspaceHostId=${workspaceHostId} requestId=${requestId} path=${path} size=${size}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: {
        success?: boolean
        size?: number
        sha256?: string
        error?: string
      }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io.to(socketId).emit('fileWriteFinishRequest', {
        requestId,
        uploadId,
        path,
        size,
        sha256,
      })
    })
  }

  /** 向指定工作主机发送 grep 搜索请求，等待响应 */
  async requestGrep(
    workspaceHostId: number,
    pattern: string,
    path: string,
    opts: { recursive?: boolean; ignoreCase?: boolean; include?: string } = {},
    timeoutMs = 30_000
  ): Promise<{ output?: string; error?: string }> {
    const requestId = randomUUID()
    const socketId = this.workspaceHostSocket.get(workspaceHostId)
    if (!socketId) {
      logger.warn(
        `requestGrep failed: workspaceHostId=${workspaceHostId} not connected`
      )
      return { error: tW('claw.workspaceHostOfflineBrief') }
    }

    logger.info(
      `requestGrep: workspaceHostId=${workspaceHostId} requestId=${requestId} pattern=${pattern.slice(0, 100)} path=${path}`
    )

    return new Promise((resolve) => {
      const key = `req:${requestId}`
      const timer = setTimeout(() => {
        this.sessionEmitter.removeListener(key, handler)
        resolve({ error: 'Request timed out' })
      }, timeoutMs)

      const handler = (data: { output?: string; error?: string }) => {
        clearTimeout(timer)
        this.sessionEmitter.removeListener(key, handler)
        resolve(data)
      }
      this.sessionEmitter.once(key, handler)
      this.io
        .to(socketId)
        .emit('grepRequest', { requestId, pattern, path, ...opts })
    })
  }

  getStats(): { workspaceHostConnections: number } {
    return { workspaceHostConnections: this.workspaceHostSocket.size }
  }
}

function mergeAiExecutorModels(
  incoming: AiExecutorInfo['models'],
  existingEnableMap?: Record<string, boolean>
): NonNullable<AiExecutorInfo['models']> {
  const source =
    incoming && incoming.length > 0
      ? incoming
      : [{ name: 'default', title: 'default' }]
  return source.map((model) => ({
    name: model.name,
    title: model.title ?? model.name,
    enable:
      existingEnableMap?.[model.name] !== undefined
        ? existingEnableMap[model.name]
        : model.enable !== false,
  }))
}
