/**
 * Web Channel Adapter
 *
 * 处理所有 Web 前端 socket.io 通信，挂载在 AgentWebsocketService (channel/web/server.ts)。
 *
 * 消息流（非阻塞事件驱动）：
 *   1. Client → sendMsg
 *   2. Adapter 立即响应 sendMsgSuccess；同时发出 message:incoming 事件
 *   3. gateway 接收事件，创建 session（若未提供），启动 Agent 循环
 *   4. agentLog 持久化用户消息，发出 message:accepted → sendMsgAck { messageId, sessionId }
 *   5. tool:start / tool:end / tool:progress → 实时推送 stageItems（progressId 恒定，前端原地更新）
 *   6. message:outgoing (correlationId 匹配) → 广播 assistant 回复，清理 in-flight 条目
 *
 * Web 渠道特殊性：镜像显示所有其他渠道（Telegram 等）的消息；支持切换 session。
 * Session 生命周期由 gateway 统一管理，渠道层不直接写 DB。
 */

import type { Server, Socket } from 'socket.io'
import { generateId } from '../../../../backend/src/utils/utils.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { config } from '../../../../backend/src/config/index.js'
import { agentManager } from '../../agent/index.js'
import {
  eventBus,
  type MessageAcceptedEvent,
  type IncomingMessageEvent,
  type MaxRoundsReachedEvent,
  type OutgoingMessageEvent,
  type SessionRunningEvent,
  type SessionTitleUpdatedEvent,
  type ToolEndEvent,
  type ToolProgressEvent,
  type ToolStartEvent,
  type AsksAnsweredEvent,
  type AgentMessageUpdatedEvent,
  type WorkflowExecuteLogReadyEvent,
} from '../../event/eventBus.js'
import { createLogger } from '../../kernel/logger.js'
import { clawDb } from '../../storage/store/index.js'
import type { AgentMessageContent } from '../../storage/store/types.js'
import { clawMessage, type ClawMessage } from '../../types/index.js'
import {
  processSessionCommand,
  resolveIncomingSession,
} from '../../storage/sessionManager.js'

const logger = createLogger('web-channel')

function nowTs(): string {
  return String(Date.now())
}

function getAuditAskId(
  content: AgentMessageContent | null | undefined
): number {
  if (!content?.asks?.length) return 0
  const raw =
    content.actionView?.data?.auditId ??
    content.review?.id ??
    content.meta?.auditId
  const auditId = Number(raw)
  return Number.isInteger(auditId) && auditId > 0 ? auditId : 0
}

function findExistingAuditAskMessage(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  content: AgentMessageContent
}): { id: number; content: AgentMessageContent } | null {
  const auditId = getAuditAskId(input.content)
  if (!auditId || input.sessionId <= 0) return null
  const { rows } = clawDb.listAgentMessagesBefore(
    input.tenantId,
    input.userId,
    input.agentId,
    50,
    undefined,
    input.sessionId
  )
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]
    if (row.role !== 'assistant') continue
    if (getAuditAskId(row.content) === auditId) {
      return { id: row.id, content: row.content }
    }
  }
  return null
}

function parseAgentId(v: unknown): number {
  const n = parseInt(String(v), 10)
  return Number.isFinite(n) ? n : 0
}

function parseWorkflowExecuteResult(result?: string): {
  logId?: number
  status?: string
  summary?: string
  workflowName?: string
  workflowTitle?: string
} | null {
  if (!result) return null
  const payload = safeJsonParse(
    result,
    null,
    'webChannel.workflowExecuteResult'
  ) as Record<string, any> | null
  if (!payload) return null
  const output =
    typeof payload.output === 'string'
      ? safeJsonParse(
          payload.output,
          {} as Record<string, any>,
          'webChannel.workflowExecuteOutput'
        )
      : payload
  const meta =
    payload.meta && typeof payload.meta === 'object'
      ? (payload.meta as Record<string, any>)
      : {}
  const merged = {
    ...(output && typeof output === 'object'
      ? (output as Record<string, any>)
      : {}),
    ...meta,
  }
  const logId = Number(merged.logId)
  return {
    logId: Number.isFinite(logId) && logId > 0 ? logId : undefined,
    status: typeof merged.status === 'string' ? merged.status : undefined,
    summary: typeof merged.summary === 'string' ? merged.summary : undefined,
    workflowName:
      typeof merged.workflowName === 'string'
        ? merged.workflowName
        : typeof merged.workflow_name === 'string'
          ? merged.workflow_name
          : undefined,
    workflowTitle:
      typeof merged.workflowTitle === 'string'
        ? merged.workflowTitle
        : undefined,
  }
}

function workflowNameFromMeta(meta?: Record<string, any>): string {
  const detail = safeJsonParse(
    String(meta?.detail ?? '{}'),
    {} as Record<string, any>,
    'webChannel.workflowExecuteMeta'
  )
  return String(detail.workflow_name ?? detail.workflowName ?? 'workflow')
}

function buildWorkflowExecuteContent(input: {
  name: string
  title?: string
  status?: string
  logId?: number
  summary?: string
  meta?: Record<string, any>
  source: AgentMessageContent['source']
}): AgentMessageContent {
  const status = input.status === 'pause' ? 'paused' : input.status
  return {
    role: 'assistant',
    workflow: {
      name: input.name,
      title: input.title || input.name,
      status:
        status === 'paused' ||
        status === 'failed' ||
        status === 'cancelled' ||
        status === 'success'
          ? status
          : 'running',
      logId: input.logId || undefined,
      summary: input.summary || undefined,
    },
    meta: input.meta,
    source: input.source,
    timestamp: nowTs(),
  }
}

/**
 * Build tool-end message content from a ToolEndEvent.
 * Three branches: workflow success, workflow failure, or generic stage update.
 */
function buildToolEndContent(
  evt: ToolEndEvent,
  info: { title?: string; meta?: Record<string, any> } | undefined,
  workflowResult: ReturnType<typeof parseWorkflowExecuteResult> | null,
  source: AgentMessageContent['source']
): AgentMessageContent {
  if (evt.toolName === 'workflow_execute' && evt.success) {
    return buildWorkflowExecuteContent({
      name: workflowResult?.workflowName || workflowNameFromMeta(info?.meta),
      title:
        workflowResult?.workflowTitle ||
        workflowResult?.workflowName ||
        workflowNameFromMeta(info?.meta),
      status: workflowResult?.status || 'success',
      logId: workflowResult?.logId,
      meta: info?.meta,
      source,
    })
  }

  if (evt.toolName === 'workflow_execute') {
    return buildWorkflowExecuteContent({
      name: workflowResult?.workflowName || workflowNameFromMeta(info?.meta),
      title:
        workflowResult?.workflowTitle ||
        workflowResult?.workflowName ||
        workflowNameFromMeta(info?.meta),
      status: 'failed',
      logId: workflowResult?.logId,
      summary: workflowResult?.summary || evt.result || undefined,
      meta: info?.meta,
      source,
    })
  }

  return {
    role: 'assistant' as const,
    stage: {
      title: info?.title ?? evt.toolName,
      status: evt.success ? 'success' : 'error',
      success: evt.success ? (evt.result ?? undefined) : undefined,
      error: evt.success ? undefined : (evt.result ?? undefined),
    },
    meta: info?.meta,
    source,
    timestamp: nowTs(),
  } as AgentMessageContent
}

// ─── Per in-flight request ─────────────────────────────────────────────────

interface InFlightRequest {
  socketId: string
  agentId: number
  userId: number
  /** Session this request belongs to (0 = unknown until resolved) */
  sessionId: number
  /** Original user text — used for progress display */
  userText: string
}

export class WebChannelAdapter {
  private io!: Server
  /** agentId → Set<socketId> */
  private agentSubs = new Map<number, Set<string>>()
  /** socketId → agentId */
  private socketAgent = new Map<string, number>()
  private unsubscribers: Array<() => void> = []
  /** correlationId → active in-flight request */
  private _inFlightMap = new Map<string, InFlightRequest>()
  /** agentId → correlationId of the CURRENT active (most recently sent) request.
   * Used to route workflow tool events (chatId=0) to the correct session. */
  private _agentActiveCorrelation = new Map<number, string>()
  /** Non-web channel: `agentId:toolCallId` → { title, meta } for tool:end broadcast */
  private _channelToolInfo = new Map<
    string,
    { title: string; meta: Record<string, any> }
  >()

  private _requireSocketAuth(
    socket: Socket,
    requestId?: string
  ): { userId: number; tenantId: number } | null {
    const userId = Number(socket.data.userId as string | number)
    const tenantId = Number(socket.data.tenantId as string | number)
    if (userId <= 0) {
      if (requestId)
        socket.emit('message', {
          id: requestId,
          type: 'error',
          msg: 'Unauthorized',
        })
      return null
    }
    if (tenantId <= 0) {
      if (requestId)
        socket.emit('message', {
          id: requestId,
          type: 'error',
          msg: 'Unauthorized',
        })
      return null
    }
    return { userId, tenantId }
  }

  initialize(io: Server): void {
    this.io = io
    this._listenEventBus()
    logger.info('WebChannelAdapter initialized')
  }

  // ─── Socket connection handler ───────────────────────────────────────────

  /** Called by AgentWebsocketService for each new socket connection (after auth binding) */
  handleConnection(socket: Socket): void {
    logger.debug({ socketId: socket.id }, 'web_client_connected')
    socket.on('message', async (msg: any) => {
      await this.handleMessage(socket, msg)
    })
    socket.on('disconnect', () => {
      this.handleDisconnect(socket.id)
      logger.debug({ socketId: socket.id }, 'web_client_disconnected')
    })
  }

  /** Handle a single message frame — called by AgentWebsocketService after auth is confirmed */
  handleMessage(socket: Socket, msg: any): void {
    try {
      const { id, type, data } = msg ?? {}
      switch (type) {
        case 'subscribe':
          this._handleSubscribe(socket, data?.agentId)
          break
        case 'sendMsg':
          this._handleSendMsg(socket, data, id)
          break
        case 'history':
          this._handleHistory(socket, data, id)
          break
        case 'clearMsgs':
          this._handleClearMsgs(socket, data, id)
          break
        case 'newSession':
          this._handleNewSession(socket, data, id)
          break
        default:
          logger.warn({ type }, 'Unknown web channel message type')
      }
    } catch (err) {
      logger.error({ err }, 'web_channel_error')
      socket.emit('message', {
        id: generateId(),
        type: 'error',
        msg: String(err),
      })
    }
  }

  /** Called when a socket disconnects */
  handleDisconnect(socketId: string): void {
    this._cleanupSocket(socketId)
  }

  private _listenEventBus(): void {
    /** Resolve which subscribed agentId to broadcast to (falls back to supervisor) */
    const resolveSubId = (agentId: number): number => {
      if (this.agentSubs.has(agentId)) return agentId
      const sup = agentManager
        .listAll()
        .find((m) => m.roleName === 'supervisor')
      if (sup && this.agentSubs.has(sup.id)) return sup.id
      return -1
    }

    // ── Non-web channel incoming: mirror user messages to web subscribers ──

    const onIncoming = (evt: IncomingMessageEvent) => {
      if (evt.source === 'web') return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const content: AgentMessageContent = {
        role: 'user',
        text: evt.content.text ?? undefined,
        images: evt.content.image?.url ? [evt.content.image.url] : undefined,
        source: 'channel',
        timestamp: nowTs(),
      }
      this._broadcast(agentId, 'msg', {
        id: generateId(),
        sessionId: evt.sessionId ?? 0,
        role: 'user',
        content,
      })
    }

    // ── Non-web channel outgoing: mirror assistant replies to web subscribers ──
    // Also handles web-source outgoing without correlationId (e.g. asks tool from workflow session)

    const onOutgoing = (evt: OutgoingMessageEvent) => {
      // Skip normal web replies — they are handled by onWebOutgoing via correlationId
      if (evt.source === 'web' && evt.correlationId) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      // Channel tool messages are already broadcast as independent messages; no finalization needed.
      // Use dbContent if available (preserves asks/stageItems/actionView fields)
      const broadcastContent: AgentMessageContent = evt.dbContent ?? {
        role: 'assistant',
        text: evt.content.text ?? undefined,
        source: evt.source ?? 'channel',
        timestamp: nowTs(),
      }
      const agent = agentManager.get(evt.agentId)
      const existingAuditAsk = agent
        ? findExistingAuditAskMessage({
            tenantId: agent.tenantId,
            userId: evt.userId,
            agentId: evt.agentId,
            sessionId: evt.sessionId ?? 0,
            content: broadcastContent,
          })
        : null
      this._broadcast(agentId, 'msg', {
        id: existingAuditAsk?.id ?? evt.msgId ?? generateId(),
        sessionId: evt.sessionId ?? 0,
        role: 'assistant',
        content: existingAuditAsk?.content ?? broadcastContent,
      })
    }

    // ── Tool events: each call = one independent broadcast message ──

    const onChannelToolStart = (evt: ToolStartEvent) => {
      if (evt.internal) return
      if (evt.toolName === 'asks') return
      if (evt.chatId === 0) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const action =
        typeof evt.params?.['action'] === 'string'
          ? (evt.params['action'] as string)
          : undefined
      const reasoning =
        typeof evt.params?.['reasoning'] === 'string'
          ? (evt.params['reasoning'] as string)
          : undefined
      const detail: Record<string, unknown> = { ...(evt.params ?? {}) }
      if (reasoning) delete detail['reasoning']
      const label = action ? `${evt.toolName}.${action}` : evt.toolName
      const title = reasoning || label
      const toolMeta: Record<string, any> = {
        toolCallId: evt.toolCallId,
        toolName: evt.toolName,
        label,
      }
      if (Object.keys(detail).length > 0)
        toolMeta.detail = JSON.stringify(detail)
      // 用 toolCallId 作为消息 ID，tool:end 时直接用同一 ID 更新，无需内存映射
      this._channelToolInfo.set(`${evt.agentId}:${evt.toolCallId}`, {
        title,
        meta: toolMeta,
      })
      this._broadcast(agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: evt.sessionId ?? 0,
        role: 'assistant',
        content:
          evt.toolName === 'workflow_execute'
            ? buildWorkflowExecuteContent({
                name: String(evt.params?.['workflow_name'] ?? 'workflow'),
                status: 'running',
                meta: toolMeta,
                source: 'channel',
              })
            : ({
                role: 'assistant',
                stage: { title, status: 'running' },
                meta: toolMeta,
                source: 'channel',
                timestamp: nowTs(),
              } as AgentMessageContent),
      })
    }

    const onChannelToolEnd = (evt: ToolEndEvent) => {
      if (evt.internal) return
      if (evt.toolName === 'asks') return
      if (evt.chatId === 0) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const key = `${evt.agentId}:${evt.toolCallId}`
      const info = this._channelToolInfo.get(key)
      this._channelToolInfo.delete(key)
      const workflowResult =
        evt.toolName === 'workflow_execute'
          ? parseWorkflowExecuteResult(evt.result)
          : null
      // toolCallId 即消息 ID，直接广播更新
      this._broadcast(agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: evt.sessionId ?? 0,
        role: 'assistant',
        content: buildToolEndContent(evt, info, workflowResult, 'channel'),
      })
    }

    const onChannelToolProgress = (evt: ToolProgressEvent) => {
      if (evt.meta?.internal) return
      if (evt.toolName === 'asks' || evt.toolName === 'workflow_execute') return
      if (evt.chatId === 0) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const key = `${evt.agentId}:${evt.toolCallId}`
      const info = this._channelToolInfo.get(key)
      const meta = { ...(info?.meta ?? {}), ...(evt.meta ?? {}) }
      this._broadcast(agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: evt.sessionId ?? 0,
        role: 'assistant',
        content: {
          role: 'assistant',
          stage: {
            title: evt.stepTitle || info?.title || evt.toolName,
            status: evt.stepStatus,
            success: evt.stepContent || undefined,
          },
          meta,
          source: 'channel',
          timestamp: nowTs(),
        } as AgentMessageContent,
      })
    }

    // ── Web tool events: each call = one independent broadcast message ──

    // 追踪当前 turn 中是否有活动的工作流执行（workflow_execute），
    // 子工具（如 workspaceHost）的 start/progress/end 事件不应该单独显示为聊天消息，
    // 而应该通过工作流卡片的状态更新来呈现。
    const activeWorkflowCorrelations = new Set<string>()

    const onWebToolStart = (evt: ToolStartEvent) => {
      if (evt.internal) return
      if (evt.toolName === 'asks') return
      if (evt.chatId !== 0) return
      const correlationId = this._agentActiveCorrelation.get(evt.agentId)
      if (!correlationId) return
      const req = this._inFlightMap.get(correlationId)
      if (!req || req.agentId !== evt.agentId) return
      // 子工具在工作流执行期间不单独广播消息
      if (
        evt.toolName !== 'workflow_execute' &&
        activeWorkflowCorrelations.has(correlationId)
      )
        return
      const action =
        typeof evt.params?.['action'] === 'string'
          ? (evt.params['action'] as string)
          : undefined
      const reasoning =
        typeof evt.params?.['reasoning'] === 'string'
          ? (evt.params['reasoning'] as string)
          : undefined
      const detail: Record<string, unknown> = { ...(evt.params ?? {}) }
      if (reasoning) delete detail['reasoning']
      const label = action ? `${evt.toolName}.${action}` : evt.toolName
      const title = reasoning || label
      const toolMeta: Record<string, any> = {
        toolCallId: evt.toolCallId,
        toolName: evt.toolName,
        label,
      }
      if (Object.keys(detail).length > 0)
        toolMeta.detail = JSON.stringify(detail)
      // 用 toolCallId 作为消息 ID，tool:end 时直接用同一 ID 更新，无需内存映射
      this._channelToolInfo.set(`${evt.agentId}:${evt.toolCallId}`, {
        title,
        meta: toolMeta,
      })
      if (evt.toolName === 'workflow_execute') {
        activeWorkflowCorrelations.add(correlationId)
      }
      this._broadcast(req.agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: req.sessionId,
        role: 'assistant',
        content:
          evt.toolName === 'workflow_execute'
            ? buildWorkflowExecuteContent({
                name: String(evt.params?.['workflow_name'] ?? 'workflow'),
                status: 'running',
                meta: toolMeta,
                source: 'web',
              })
            : ({
                role: 'assistant',
                stage: { title, status: 'running' },
                meta: toolMeta,
                source: 'web',
                timestamp: nowTs(),
              } as AgentMessageContent),
      })
    }

    const onWebToolEnd = (evt: ToolEndEvent) => {
      if (evt.internal) return
      if (evt.toolName === 'asks') return
      if (evt.chatId !== 0) return
      const correlationId = this._agentActiveCorrelation.get(evt.agentId)
      if (!correlationId) return
      const req = this._inFlightMap.get(correlationId)
      if (!req || req.agentId !== evt.agentId) return
      // 子工具在工作流执行期间不单独更新消息
      if (
        evt.toolName !== 'workflow_execute' &&
        activeWorkflowCorrelations.has(correlationId)
      )
        return
      if (evt.toolName === 'workflow_execute') {
        activeWorkflowCorrelations.delete(correlationId)
      }
      const key = `${evt.agentId}:${evt.toolCallId}`
      const info = this._channelToolInfo.get(key)
      this._channelToolInfo.delete(key)
      const workflowResult =
        evt.toolName === 'workflow_execute' && evt.success
          ? parseWorkflowExecuteResult(evt.result)
          : null
      // toolCallId 即消息 ID，直接广播更新
      this._broadcast(req.agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: req.sessionId,
        role: 'assistant',
        content: buildToolEndContent(evt, info, workflowResult, 'web'),
      })
    }

    const onWebToolProgress = (evt: ToolProgressEvent) => {
      if (evt.meta?.internal) return
      if (evt.toolName === 'asks' || evt.toolName === 'workflow_execute') return
      if (evt.chatId !== 0) return
      const correlationId = this._agentActiveCorrelation.get(evt.agentId)
      if (!correlationId) return
      const req = this._inFlightMap.get(correlationId)
      if (!req || req.agentId !== evt.agentId) return
      // 子工具在工作流执行期间的进度不单独广播消息
      if (activeWorkflowCorrelations.has(correlationId)) return
      const key = `${evt.agentId}:${evt.toolCallId}`
      const info = this._channelToolInfo.get(key)
      const meta = { ...(info?.meta ?? {}), ...(evt.meta ?? {}) }
      this._broadcast(req.agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: req.sessionId,
        role: 'assistant',
        content: {
          role: 'assistant',
          stage: {
            title: evt.stepTitle || info?.title || evt.toolName,
            status: evt.stepStatus,
            success: evt.stepContent || undefined,
          },
          meta,
          source: 'web',
          timestamp: nowTs(),
        } as AgentMessageContent,
      })
    }

    const onWorkflowExecuteLogReady = (evt: WorkflowExecuteLogReadyEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const key = `${evt.agentId}:${evt.toolCallId}`
      const info = this._channelToolInfo.get(key)
      this._broadcast(agentId, 'msg', {
        id: evt.toolCallId,
        sessionId: evt.sessionId,
        role: 'assistant',
        content: buildWorkflowExecuteContent({
          name: evt.workflowName,
          title: evt.workflowTitle || evt.workflowName,
          status: evt.status,
          logId: evt.logId,
          summary: evt.summary,
          meta: info?.meta,
          source: 'web',
        }),
      })
    }

    // ── message:accepted: send real DB ID to the initiating client ──

    const onMessageAccepted = (evt: MessageAcceptedEvent) => {
      const req = this._inFlightMap.get(evt.correlationId)
      if (!req) return
      this.io.to(req.socketId).emit('message', {
        id: generateId(),
        type: 'sendMsgAck',
        data: {
          correlationId: evt.correlationId,
          messageId: evt.messageId,
          sessionId: evt.sessionId,
        },
      })
    }

    // ── message:outgoing (web source, has correlationId): resolve in-flight request ──

    const onWebOutgoing = (evt: OutgoingMessageEvent) => {
      if (evt.source !== 'web' || !evt.correlationId) return
      const req = this._inFlightMap.get(evt.correlationId)
      if (!req) return
      this._resolveInFlight(
        evt.correlationId,
        req,
        evt.content.text ?? '',
        evt.dbContent
      )
    }

    // ── agent:maxRoundsReached: resolve any web in-flight for this agent ──

    const onMaxRoundsReached = (evt: MaxRoundsReachedEvent) => {
      const activeCorrelationId = this._agentActiveCorrelation.get(evt.agentId)
      if (activeCorrelationId) {
        this._inFlightMap.delete(activeCorrelationId)
        this._agentActiveCorrelation.delete(evt.agentId)
      }
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      const agent = agentManager.get(evt.agentId)
      import('../../../../backend/src/locale/index.js')
        .then(({ getUserLang }) => {
          const userId = agent?.userId ?? 0
          const tenantId = agent?.tenantId ?? 0
          getUserLang(tenantId, userId)
            .then((lang: string) => {
              const isZh = lang !== 'en-US'
              this._broadcast(agentId, 'msg', {
                id: generateId(),
                role: 'assistant',
                content: {
                  role: 'assistant',
                  text: isZh
                    ? '已达到最大工具调用轮次，任务尚未完成。发送「继续运行」继续，或发送新消息重新开始。'
                    : 'Max tool call rounds reached, task not complete. Send "continue" to resume, or send a new message to restart.',
                  suggests: [{ text: isZh ? '继续运行' : 'Continue' }],
                  source: 'channel',
                  timestamp: nowTs(),
                } as AgentMessageContent,
              })
            })
            .catch(() => {})
        })
        .catch(() => {})
    }

    const onAsksAnswered = (evt: AsksAnsweredEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'msg', {
        id: String(evt.msgId),
        sessionId: evt.sessionId,
        role: 'assistant',
        content: evt.content,
      })
    }

    const onAgentMessageUpdated = (evt: AgentMessageUpdatedEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'msg', {
        id: String(evt.msgId),
        sessionId: evt.sessionId,
        role: 'assistant',
        content: evt.content,
      })
    }

    /** Broadcast session running state changes to web subscribers */
    const onSessionRunning = (evt: SessionRunningEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'sessionRunning', {
        sessionId: evt.sessionId,
        running: evt.running,
      })
    }

    /** Broadcast session title updates to web subscribers */
    const onSessionTitleUpdated = (evt: SessionTitleUpdatedEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'sessionTitleUpdated', {
        sessionId: evt.sessionId,
        title: evt.title,
      })
    }

    eventBus.on('claw:session:running', onSessionRunning)
    eventBus.on('claw:session:titleUpdated', onSessionTitleUpdated)
    eventBus.on('claw:message:incoming', onIncoming)
    eventBus.on('claw:message:outgoing', onOutgoing)
    eventBus.on('claw:message:outgoing', onWebOutgoing)
    eventBus.on('claw:agent:maxRoundsReached', onMaxRoundsReached)
    eventBus.on('claw:tool:start', onChannelToolStart)
    eventBus.on('claw:tool:end', onChannelToolEnd)
    eventBus.on('claw:tool:progress', onChannelToolProgress)
    eventBus.on('claw:tool:start', onWebToolStart)
    eventBus.on('claw:tool:end', onWebToolEnd)
    eventBus.on('claw:tool:progress', onWebToolProgress)
    eventBus.on('claw:workflowExecute:logReady', onWorkflowExecuteLogReady)
    eventBus.on('claw:message:accepted', onMessageAccepted)
    eventBus.on('claw:asks:answered', onAsksAnswered)
    eventBus.on('claw:agentMessage:updated', onAgentMessageUpdated)

    eventBus.on('claw:message:accepted', onMessageAccepted)

    this.unsubscribers.push(() => {
      eventBus.off('claw:session:running', onSessionRunning)
      eventBus.off('claw:session:titleUpdated', onSessionTitleUpdated)
      eventBus.off('claw:message:incoming', onIncoming)
      eventBus.off('claw:message:outgoing', onOutgoing)
      eventBus.off('claw:message:outgoing', onWebOutgoing)
      eventBus.off('claw:agent:maxRoundsReached', onMaxRoundsReached)
      eventBus.off('claw:tool:start', onChannelToolStart)
      eventBus.off('claw:tool:end', onChannelToolEnd)
      eventBus.off('claw:tool:progress', onChannelToolProgress)
      eventBus.off('claw:tool:start', onWebToolStart)
      eventBus.off('claw:tool:end', onWebToolEnd)
      eventBus.off('claw:tool:progress', onWebToolProgress)
      eventBus.off('claw:workflowExecute:logReady', onWorkflowExecuteLogReady)
      eventBus.off('claw:message:accepted', onMessageAccepted)
      eventBus.off('claw:asks:answered', onAsksAnswered)
      eventBus.off('claw:agentMessage:updated', onAgentMessageUpdated)
    })
  }

  // ─── Internal helpers ────────────────────────────────────────────────────

  /** Finalize a completed in-flight request: broadcast reply */
  private _resolveInFlight(
    correlationId: string,
    req: InFlightRequest,
    replyText: string,
    dbContent?: AgentMessageContent
  ): void {
    this._inFlightMap.delete(correlationId)
    if (this._agentActiveCorrelation.get(req.agentId) === correlationId) {
      this._agentActiveCorrelation.delete(req.agentId)
    }
    this._broadcast(req.agentId, 'msg', {
      id: generateId(),
      sessionId: req.sessionId,
      role: 'assistant',
      content:
        dbContent ??
        ({
          role: 'assistant',
          text: replyText,
          source: 'web',
          timestamp: nowTs(),
        } as AgentMessageContent),
    })
    // DB persistence（含 session 消息统计）由 agentLog.ts 通过 message:outgoing 事件统一处理
  }

  // ─── Subscribe ────────────────────────────────────────────────────────────

  private _handleSubscribe(socket: Socket, rawAgentId: unknown): void {
    const agentId = parseAgentId(rawAgentId)
    this._cleanupSocket(socket.id)
    if (!this.agentSubs.has(agentId)) this.agentSubs.set(agentId, new Set())
    this.agentSubs.get(agentId)!.add(socket.id)
    this.socketAgent.set(socket.id, agentId)
    socket.emit('message', {
      id: generateId(),
      type: 'subscribeSuccess',
      data: { agentId },
    })
    logger.debug({ socketId: socket.id, agentId }, 'subscribed')
  }

  // ─── Send Msg ─────────────────────────────────────────────────────────────

  /** Parse a data: URL into base64 data and MIME type */
  private _parseDataUrl(
    url: string
  ): { data: string; mimeType: string } | null {
    const m = url.match(/^data:([^;]+);base64,(.+)$/)
    if (!m) return null
    return { mimeType: m[1], data: m[2] }
  }

  private _handleSendMsg(socket: Socket, data: any, requestId: string): void {
    const auth = this._requireSocketAuth(socket, requestId)
    if (!auth) return

    const agentId = parseAgentId(data?.agentId)
    const text: string = String(data?.text ?? '').trim()
    const images: Array<{ name: string; url: string; size?: number }> =
      data?.images ?? []
    const hasText = text.length > 0
    const hasImages = images.length > 0
    if (!hasText && !hasImages) {
      socket.emit('message', {
        id: requestId,
        type: 'error',
        msg: 'Message cannot be empty',
      })
      return
    }

    const frontendSessionId = parseInt(String(data?.sessionId ?? 0), 10) || 0
    if (frontendSessionId <= 0) {
      socket.emit('message', {
        id: requestId,
        type: 'error',
        msg: 'A valid sessionId is required before sending a message',
      })
      return
    }
    if (hasText && (text === '/new' || /^\/session(\s+\d+)?$/.test(text))) {
      socket.emit('message', {
        id: requestId,
        type: 'error',
        msg: 'Session commands must use the dedicated session operation',
      })
      return
    }

    const agent =
      agentId === 0
        ? (agentManager.listAll().find((w) => w.roleName === 'supervisor') ??
          agentManager.listAll()[0])
        : agentManager.get(agentId)
    if (!agent) {
      socket.emit('message', {
        id: requestId,
        type: 'error',
        msg:
          config.lang !== 'en-US'
            ? `Agent ${agentId} 不存在`
            : `Agent ${agentId} not found`,
      })
      return
    }

    const userSocketId = auth.userId
    const agentIdNum = agentId || agent.id || 0

    // ── 在 emit message:incoming 前解析 session ──
    const sessionResult = resolveIncomingSession({
      tenantId: auth.tenantId,
      userId: auth.userId,
      agentId: agentIdNum,
      channelId: 0,
      text,
      sessionId: frontendSessionId,
    })

    if (sessionResult.isCommand || sessionResult.sessionId <= 0) {
      // 会话不存在或不属于当前用户时，不应继续创建或发送消息。
      socket.emit('message', {
        id: requestId,
        type: 'error',
        msg:
          (sessionResult.commandResult as any)?.message ?? 'Invalid sessionId',
      })
      return
    }

    // ── Session 已验证后再建立请求追踪并确认发送 ──
    const correlationId = generateId()
    const req: InFlightRequest = {
      socketId: socket.id,
      agentId: agentIdNum,
      userId: userSocketId,
      sessionId: sessionResult.sessionId,
      userText: text || (hasImages ? `[${images.length} image(s)]` : ''),
    }
    this._inFlightMap.set(correlationId, req)
    this._agentActiveCorrelation.set(agentIdNum, correlationId)
    socket.emit('message', {
      id: requestId,
      type: 'sendMsgSuccess',
      data: { correlationId, sessionId: sessionResult.sessionId },
    })

    // Build content for the event bus (ClawMessage)
    let content: ClawMessage
    if (hasImages) {
      const parsed = this._parseDataUrl(images[0].url)
      content = clawMessage.image({
        url: images[0].url,
        data: parsed?.data,
        mimeType: parsed?.mimeType,
        caption: text || undefined,
      })
    } else {
      content = clawMessage.text(text)
    }

    // ── 在 session 确定后广播用户消息（用于前端即时显示）──
    const broadcastContent: AgentMessageContent = {
      role: 'user',
      text: hasImages ? text || `[图片]` : text,
      source: 'web',
      timestamp: nowTs(),
    }
    if (hasImages) {
      broadcastContent.images = images.map((img) => img.url)
    }
    this._broadcast(agentIdNum, 'msg', {
      id: correlationId,
      sessionId: sessionResult.sessionId,
      role: 'user',
      content: broadcastContent,
    })

    // ── 普通消息：fire-and-forget 到事件总线 ──
    eventBus.emit('claw:message:incoming', {
      agentId: agentIdNum,
      chatId: 0,
      content,
      userId: auth.userId,
      messageId: 0,
      timestamp: new Date(),
      source: 'web',
      sessionId: sessionResult.sessionId,
      channelId: 0,
      correlationId,
    })
  }

  // ─── History ──────────────────────────────────────────────────────────────

  private _handleHistory(socket: Socket, data: any, requestId: string): void {
    const auth = this._requireSocketAuth(socket, requestId)
    if (!auth) return
    const agentId = parseAgentId(data?.agentId)
    const taskId: number = parseInt(String(data?.taskId ?? 0), 10) || 0
    const requestedSessionId: number =
      parseInt(String(data?.sessionId ?? 0), 10) || 0
    const limit = Math.min(Number(data?.limit ?? 20), 100)
    const beforeId: number | undefined =
      data?.beforeId > 0 ? Number(data.beforeId) : undefined
    let sessionId = requestedSessionId
    if (sessionId === 0 && beforeId == null) {
      const latestMessage = clawDb.listAgentMessagesBefore(
        auth.tenantId,
        auth.userId,
        agentId,
        1,
        undefined,
        0
      ).rows[0]
      sessionId = latestMessage?.sessionId ?? 0
    }
    const { rows, hasMore } = clawDb.listAgentMessagesBefore(
      auth.tenantId,
      auth.userId,
      agentId,
      limit,
      beforeId,
      sessionId
    )
    const messages = rows.map((row) => ({
      id: String(row.id),
      role: row.role,
      content: row.content,
    }))
    const latestSessionId =
      sessionId || (rows.length > 0 ? rows[rows.length - 1].sessionId : 0)
    socket.emit('message', {
      id: requestId,
      type: 'msgHistory',
      data: {
        agentId,
        taskId,
        messages,
        hasMore,
        beforeId: beforeId ?? null,
        sessionId: latestSessionId,
      },
    })
  }

  // ─── Clear Messages ───────────────────────────────────────────────────────

  private _handleClearMsgs(socket: Socket, data: any, requestId: string): void {
    const auth = this._requireSocketAuth(socket, requestId)
    if (!auth) return
    const agentId = parseAgentId(data?.agentId)
    const taskId: number = parseInt(String(data?.taskId ?? 0), 10) || 0
    const sessionId: number = parseInt(String(data?.sessionId ?? 0), 10) || 0
    clawDb.clearAgentMessages(auth.tenantId, auth.userId, agentId)
    eventBus.emit('claw:session:clear', { agentId, sessionId })
    this._broadcast(agentId, 'msgsCleared', { agentId, taskId })
    socket.emit('message', { id: requestId, type: 'clearMsgsSuccess' })
    logger.debug({ agentId, taskId }, 'Messages cleared')
  }

  // ─── New Session ──────────────────────────────────────────────────────────

  private _handleNewSession(
    socket: Socket,
    data: any,
    requestId: string
  ): void {
    const auth = this._requireSocketAuth(socket, requestId)
    if (!auth) return
    const agentId = parseAgentId(data?.agentId)
    const taskId: number = parseInt(String(data?.taskId ?? 0), 10) || 0
    const newCmd = processSessionCommand(
      '/new',
      auth.tenantId,
      auth.userId,
      agentId || 0,
      0
    )
    const newSessionId = newCmd.type === 'new' ? newCmd.sessionId : 0
    socket.emit('message', {
      id: requestId,
      type: 'newSessionSuccess',
      data: { sessionId: newSessionId },
    })
    logger.debug({ agentId, taskId, newSessionId }, 'New session started')
  }

  // ─── Broadcast helpers ────────────────────────────────────────────────────

  _broadcast(agentId: number, type: string, data: any): void {
    const sockets = this.agentSubs.get(agentId)
    if (!sockets || sockets.size === 0) return
    const payload = { id: generateId(), type, data }
    sockets.forEach((sid) => this.io.to(sid).emit('message', payload))
  }

  private _cleanupSocket(socketId: string): void {
    const prevAgentId = this.socketAgent.get(socketId)
    if (prevAgentId !== undefined) {
      this.agentSubs.get(prevAgentId)?.delete(socketId)
      this.socketAgent.delete(socketId)
    }
  }

  getStats(): { agentConnections: number } {
    let total = 0
    this.agentSubs.forEach((s) => {
      total += s.size
    })
    return { agentConnections: total }
  }

  destroy(): void {
    this.unsubscribers.forEach((fn) => fn())
    this.unsubscribers = []
    this._inFlightMap.clear()
    logger.info('WebChannelAdapter destroyed')
  }
}
