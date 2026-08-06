import type { Server, Socket } from 'socket.io'
import { config } from '../../../../backend/src/config/index.js'
import { generateId } from '../../../../backend/src/utils/utils.js'
import { agentManager } from '../../agent/index.js'
import {
  eventBus,
  type AgentMessageUpdatedEvent,
  type AsksAnsweredEvent,
  type ExternalAgentAskEvent,
  type ExternalAgentStreamEvent,
  type IncomingMessageEvent,
  type MaxRoundsReachedEvent,
  type MessageAcceptedEvent,
  type OutgoingMessageEvent,
  type SessionRunningEvent,
  type SessionTitleUpdatedEvent,
  type ToolEndEvent,
  type ToolProgressEvent,
  type ToolStartEvent,
  type WorkflowExecuteLogReadyEvent,
} from '../../event/eventBus.js'
import { createLogger } from '../../kernel/logger.js'
import { resolveIncomingSession } from '../../storage/sessionManager.js'
import {
  buildToolEndContent,
  buildWorkflowExecuteContent,
  parseWorkflowExecuteResult,
} from '../../storage/store/agentMessageContent.js'
import { listAgentTurnsBefore } from '../../storage/store/agentTurnService.js'
import { clawDb } from '../../storage/store/index.js'
import type { AgentMessageContent } from '../../storage/store/types.js'
import { clawMessage, type ClawMessage } from '../../types/index.js'
import {
  handleAnswerAskAction,
  handleNewSessionAction,
} from './sessionActions.js'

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
  private agentSubs = new Map<number, Set<string>>()
  private socketAgent = new Map<string, number>()
  private unsubscribers: Array<() => void> = []
  private _inFlightMap = new Map<string, InFlightRequest>()
  private _agentActiveCorrelation = new Map<number, string>()
  private _channelToolInfo = new Map<
    string,
    { title: string; meta: Record<string, any> }
  >()
  /** correlationIds whose external agent stream already broadcast the final text */
  private externalAgentStreamDone = new Set<string>()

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
        case 'answerAsk':
          this._handleAnswerAsk(socket, data, id)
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

  handleDisconnect(socketId: string): void {
    this._cleanupSocket(socketId)
  }

  private _listenEventBus(): void {
    const resolveSubId = (agentId: number): number => {
      if (this.agentSubs.has(agentId)) return agentId
      const sup = agentManager
        .listAll()
        .find((m) => m.roleName === 'supervisor')
      if (sup && this.agentSubs.has(sup.id)) return sup.id
      return -1
    }

    const onIncoming = (evt: IncomingMessageEvent) => {
      if (evt.source === 'web' || evt.source === 'ask_response') return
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

    const onOutgoing = (evt: OutgoingMessageEvent) => {
      if (evt.source === 'web' && evt.correlationId) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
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

    const onChannelToolStart = (evt: ToolStartEvent) => {
      if (evt.source === 'workflow') return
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
      if (evt.source === 'workflow') return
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
        content: buildToolEndContent(
          evt,
          info?.title ?? evt.toolName,
          evt.toolName,
          workflowResult,
          info?.meta,
          'channel'
        ),
      })
    }

    const onChannelToolProgress = (evt: ToolProgressEvent) => {
      if (evt.meta?.source === 'workflow') return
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
      if (evt.source === 'workflow') return
      if (evt.toolName === 'asks') return
      if (evt.chatId !== 0) return
      // 外部 agent 的进度直接通过 claw:externalAgent:stream 流式文本展示，不显示 tool 卡片
      if (evt.toolName === 'externalAgent') return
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
      if (evt.source === 'workflow') return
      if (evt.toolName === 'asks') return
      if (evt.chatId !== 0) return
      // 外部 agent 的完成由 claw:externalAgent:stream(done) 广播
      if (evt.toolName === 'externalAgent') return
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
        content: buildToolEndContent(
          evt,
          info?.title ?? evt.toolName,
          evt.toolName,
          workflowResult,
          info?.meta,
          'web'
        ),
      })
    }

    const onWebToolProgress = (evt: ToolProgressEvent) => {
      if (evt.meta?.source === 'workflow') return
      if (evt.toolName === 'asks' || evt.toolName === 'workflow_execute') return
      if (evt.chatId !== 0) return
      // 外部 agent 的进度由 claw:externalAgent:stream 直接流式展示
      if (evt.toolName === 'externalAgent') return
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

    /**
     * 外部 agent 完整执行输出的流式文本广播：用固定 msgId 广播，前端原地更新同一条消息。
     * done 时标记该 correlationId，让 onWebOutgoing 跳过最终文本的重复广播。
     */
    const onExternalAgentStream = (evt: ExternalAgentStreamEvent) => {
      if (evt.chatId !== 0) return
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'msg', {
        id: evt.msgId,
        sessionId: evt.sessionId,
        role: 'assistant',
        content: {
          role: 'assistant',
          text: evt.text,
          source: 'web',
          timestamp: nowTs(),
        } as AgentMessageContent,
      })
      if (evt.done) {
        const correlationId = this._agentActiveCorrelation.get(agentId)
        if (correlationId) this.externalAgentStreamDone.add(correlationId)
      }
    }

    /** 外部 agent 反问：直接广播 asks 卡片（无 correlationId，不经过 message:outgoing 路由） */
    const onExternalAgentAsk = (evt: ExternalAgentAskEvent) => {
      const agentId = resolveSubId(evt.agentId)
      if (agentId === -1) return
      this._broadcast(agentId, 'msg', {
        id: evt.askId,
        sessionId: evt.sessionId,
        role: 'assistant',
        content: {
          role: 'assistant',
          text: '',
          asks: [
            {
              id: evt.askId,
              question: evt.question,
              options: evt.options.map((o, i) => ({
                label: o.label,
                value: String(i),
              })),
            },
          ],
          source: 'web',
          timestamp: nowTs(),
        } as AgentMessageContent,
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
      // 外部 agent 的最终文本已由 claw:externalAgent:stream(done) 完整广播，跳过重复发送
      if (this.externalAgentStreamDone.has(evt.correlationId)) {
        this.externalAgentStreamDone.delete(evt.correlationId)
        this._inFlightMap.delete(evt.correlationId)
        this._agentActiveCorrelation.delete(req.agentId)
        return
      }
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
    eventBus.on('claw:externalAgent:stream', onExternalAgentStream)
    eventBus.on('claw:externalAgent:ask', onExternalAgentAsk)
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
      eventBus.off('claw:externalAgent:stream', onExternalAgentStream)
      eventBus.off('claw:externalAgent:ask', onExternalAgentAsk)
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

    // ── /compact：强制压缩上下文历史，不走 LLM turn ──
    if (hasText && text === '/compact') {
      socket.emit('message', {
        id: requestId,
        type: 'sendMsgSuccess',
        data: { correlationId: '', sessionId: sessionResult.sessionId },
      })
      const isZh = config.lang !== 'en-US'
      // 广播用户侧消息（即时显示）
      this._broadcast(agentIdNum, 'msg', {
        id: generateId(),
        sessionId: sessionResult.sessionId,
        role: 'user',
        content: {
          role: 'user',
          text: '/compact',
          source: 'web',
          timestamp: nowTs(),
        } as AgentMessageContent,
      })
      // 异步执行压缩
      ;(async () => {
        const { compactSessionHistory } = await import('../../kernel/model.js')
        try {
          const result = await compactSessionHistory(
            agentIdNum,
            sessionResult.sessionId,
            auth.tenantId,
            auth.userId
          )
          const replyText =
            result.originalCount === 0
              ? isZh
                ? '当前会话没有可压缩的上下文。'
                : 'No context to compact in this session.'
              : result.summary
                ? isZh
                  ? `✅ 上下文已压缩（${result.originalCount} → ${result.compressedCount} 条消息）。\n\n**摘要**\n\n${result.summary}`
                  : `✅ Context compacted (${result.originalCount} → ${result.compressedCount} messages).\n\n**Summary**\n\n${result.summary}`
                : isZh
                  ? '上下文压缩完成。'
                  : 'Context compacted.'
          this._broadcast(agentIdNum, 'msg', {
            id: generateId(),
            sessionId: sessionResult.sessionId,
            role: 'assistant',
            content: {
              role: 'assistant',
              text: replyText,
              source: 'web',
              timestamp: nowTs(),
            } as AgentMessageContent,
          })
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err)
          this._broadcast(agentIdNum, 'msg', {
            id: generateId(),
            sessionId: sessionResult.sessionId,
            role: 'assistant',
            content: {
              role: 'assistant',
              text: isZh
                ? `上下文压缩失败：${errMsg}`
                : `Compact failed: ${errMsg}`,
              source: 'web',
              timestamp: nowTs(),
            } as AgentMessageContent,
          })
        }
      })()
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
    const turnHistory =
      sessionId > 0
        ? listAgentTurnsBefore({
            tenantId: auth.tenantId,
            userId: auth.userId,
            agentId,
            sessionId,
            limit,
            beforeTurnId: beforeId,
          })
        : { rows: [], hasMore: false }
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
        turns: turnHistory.rows,
        turnHasMore: turnHistory.hasMore,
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
    handleNewSessionAction({ socket, data, requestId, auth, logger })
  }

  // ─── Answer Ask (no user message created) ─────────────────────────────────

  private _handleAnswerAsk(socket: Socket, data: any, requestId: string): void {
    const auth = this._requireSocketAuth(socket, requestId)
    if (!auth) return
    handleAnswerAskAction({ socket, data, requestId, auth })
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
