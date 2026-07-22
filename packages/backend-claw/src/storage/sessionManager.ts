/**
 * SessionManager — 解析消息应该进入哪个会话。
 *
 * channelId = 0 表示 web 渠道或无特定渠道；Web 前端必须显式持有 sessionId。
 * 非 Web 渠道通过 channelId + chatId + threadKey 绑定到会话。
 *
 * 所有 channel adapter 在 emit message:incoming 之前，必须先调用 resolveIncomingSession()
 * 完成 session 的创建/切换，确保 sessionId 始终非零。
 */

import { eventBus } from '../event/eventBus.js'
import { createLogger } from '../kernel/logger.js'
import { modelCall } from '../../../backend/src/model/model/index.js'
import { getModelConfigList } from '../../../backend/src/utils/setting.js'
import type { AgentSessionRow as ChatSessionRow } from './store/agentSession.js'
import { clawDb } from './store/index.js'
import { getSessionChannelBindingStore } from './sessionChannelBindingStore.js'
import { writeSessionLogEvent } from './store/sessionLogWriter.js'

const logger = createLogger('session-manager')

/**
 * 创建一个新会话并返回 ID。
 * @param title 会话标题；若为空且提供了 text 则异步调用 LLM 生成标题
 * @param text  首条消息内容，用于触发 LLM 标题提取（title 为空时有效）
 */
export function createNewSession(
  tenantId: number,
  userId: number,
  agentId: number,
  channelId: number,
  title = '',
  text?: string
): number {
  const session = clawDb.insertChatSession({ tenantId, userId, agentId, title })
  logger.debug(
    { sessionId: session.id, agentId, userId, channelId },
    'New session created'
  )
  // Write session_start to session JSON Lines file
  writeSessionLogEvent(session.id, {
    type: 'session_start',
    ts: new Date().toISOString(),
    agentId,
    userId,
    tenantId,
    title: title || undefined,
  })
  if (!title && text) {
    _generateSessionTitleAsync(session.id, text, agentId, tenantId, userId)
  }
  return session.id
}

/**
 * 切换到指定会话 ID（用于 /session <id> 命令）。
 * 若 session 不存在或不属于该用户则返回 false。
 */
export function switchSession(
  tenantId: number,
  userId: number,
  agentId: number,
  channelId: number,
  sessionId: number
): boolean {
  const row = clawDb.findChatSessionById(sessionId)
  if (
    !row ||
    row.tenant_id !== tenantId ||
    row.user_id !== userId ||
    row.agent_id !== agentId
  ) {
    return false
  }
  logger.debug({ sessionId, agentId, userId, channelId }, 'Session switched')
  return true
}

/**
 * 列出某用户 agent 的所有会话（从数据库查询）。
 */
export function listSessionsForUser(
  tenantId: number,
  userId: number,
  agentId: number
): ReturnType<typeof clawDb.listChatSessions> {
  return clawDb.listChatSessions(tenantId, userId, agentId)
}

// ─── 统一会话命令处理 ─────────────────────────────────────────────────────────

export type SessionCommandResult =
  | { type: 'new'; sessionId: number }
  | { type: 'switch'; sessionId: number }
  | { type: 'list'; sessions: ChatSessionRow[] }
  | { type: 'error'; message: string }
  | { type: 'none' }

/**
 * 处理会话命令（/new、/session、/session <id>）。
 * 包含会话创建/切换和 session:clear 事件发送，供所有渠道统一调用。
 * 返回结果类型，由各渠道自行处理响应输出。
 */
export function processSessionCommand(
  text: string,
  tenantId: number,
  userId: number,
  agentId: number,
  channelId: number
): SessionCommandResult {
  if (text.trim() === '/new') {
    const sessionId = createNewSession(tenantId, userId, agentId, channelId)
    void eventBus.emit('claw:session:clear', { agentId, sessionId })
    return { type: 'new', sessionId }
  }

  const sessionMatch = text.trim().match(/^\/session(?:\s+(\d+))?$/)
  if (sessionMatch) {
    const arg = sessionMatch[1]
    if (!arg) {
      const sessions = listSessionsForUser(tenantId, userId, agentId)
      return { type: 'list', sessions }
    }
    const targetId = parseInt(arg, 10)
    if (!Number.isFinite(targetId) || targetId <= 0) {
      return { type: 'error', message: '请输入有效的会话 ID，例如：/session 5' }
    }
    const ok = switchSession(tenantId, userId, agentId, channelId, targetId)
    if (!ok) {
      return { type: 'error', message: `找不到会话 ID: ${targetId}` }
    }
    void eventBus.emit('claw:session:clear', { agentId, sessionId: targetId })
    return { type: 'switch', sessionId: targetId }
  }

  return { type: 'none' }
}

// ─── 统一消息入口：session 解析 ───────────────────────────────────────────────

export interface ResolveSessionContext {
  tenantId: number
  userId: number
  agentId: number
  /** channelId = 0 表示 web 渠道或无特定渠道；非零为实际渠道 ID */
  channelId: number
  /** 外部渠道会话目标，用于持久化 IM → Session 路由 */
  chatId?: string | number
  /** 群聊线程或平台 thread id，默认为空字符串 */
  threadKey?: string
  /** 消息文本，用于检测 session 命令及 LLM 标题生成 */
  text?: string
  /** 前端提供的 sessionId（从历史消息中恢复的），用于首次发送时沿用已有 session */
  sessionId?: number
}

export interface ResolveSessionResult {
  /** 保证 > 0 */
  sessionId: number
  isNew: boolean
  /** true 表示本条消息是 session 命令，调用方不应 emit message:incoming */
  isCommand: boolean
  commandResult?: SessionCommandResult
}

function bindChannelSession(
  ctx: ResolveSessionContext,
  sessionId: number
): void {
  if (!ctx.chatId || ctx.channelId === 0 || sessionId <= 0) return
  getSessionChannelBindingStore().bind({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    agentId: ctx.agentId,
    sessionId,
    channelId: ctx.channelId,
    chatId: String(ctx.chatId),
    threadKey: ctx.threadKey ?? '',
  })
}

function getExplicitSessionId(
  text: string,
  tenantId: number,
  userId: number,
  agentId: number
): number | undefined {
  const sessionMatch = text.match(/[#＃](?:会话|session)\s*(\d+)/i)
  if (sessionMatch) return Number(sessionMatch[1])

  const taskMatch = text.match(/[#＃](?:任务|task)\s*(\d+)/i)
  if (taskMatch) {
    const task = clawDb.findTaskById(Number(taskMatch[1]))
    if (
      task &&
      task.tenant_id === tenantId &&
      task.user_id === userId &&
      task.agent_id === agentId &&
      task.session_id
    ) {
      return task.session_id
    }
  }

  return undefined
}

function validateSessionOwner(
  sessionId: number,
  tenantId: number,
  userId: number,
  agentId: number
): boolean {
  const row = clawDb.findChatSessionById(sessionId)
  return !!(
    row &&
    row.tenant_id === tenantId &&
    row.user_id === userId &&
    row.agent_id === agentId
  )
}

/**
 * 在 emit message:incoming 之前统一调用，完成以下处理：
 * 1. 若 text 是 session 命令（/new、/session）→ 执行命令，返回 isCommand=true
 * 2. 否则 → 确保当前 session 存在（不存在则新建），返回 isCommand=false
 *
 * 返回的 sessionId 保证 > 0。
 * Session 变更通知由各 channel 自行处理（无需事件总线）。
 */
export function resolveIncomingSession(
  ctx: ResolveSessionContext
): ResolveSessionResult {
  const { tenantId, userId, agentId, channelId, text = '' } = ctx

  // ── 检测 session 命令 ──
  const trimmed = text.trim()
  const isSessionCmd =
    trimmed === '/new' || /^\/session(\s+\d+)?$/.test(trimmed)

  if (isSessionCmd) {
    const commandResult = processSessionCommand(
      trimmed,
      tenantId,
      userId,
      agentId,
      channelId
    )
    const sessionId =
      commandResult.type === 'new' || commandResult.type === 'switch'
        ? commandResult.sessionId
        : 0
    if (sessionId > 0) bindChannelSession(ctx, sessionId)
    return {
      sessionId: sessionId > 0 ? sessionId : 0,
      isNew: commandResult.type === 'new',
      isCommand: true,
      commandResult,
    }
  }

  const explicitSessionId = getExplicitSessionId(
    trimmed,
    tenantId,
    userId,
    agentId
  )
  if (explicitSessionId != null) {
    if (!validateSessionOwner(explicitSessionId, tenantId, userId, agentId)) {
      return {
        sessionId: 0,
        isNew: false,
        isCommand: true,
        commandResult: {
          type: 'error',
          message: `找不到会话 ID: ${explicitSessionId}`,
        },
      }
    }
    switchSession(tenantId, userId, agentId, channelId, explicitSessionId)
    bindChannelSession(ctx, explicitSessionId)
    return { sessionId: explicitSessionId, isNew: false, isCommand: false }
  }

  if (ctx.chatId && channelId !== 0) {
    const bindings = getSessionChannelBindingStore().findActive({
      tenantId,
      userId,
      agentId,
      channelId,
      chatId: String(ctx.chatId),
      threadKey: ctx.threadKey ?? '',
    })
    if (bindings.length === 1) {
      const sessionId = bindings[0]!.session_id
      return { sessionId, isNew: false, isCommand: false }
    }
    if (bindings.length > 1) {
      const tips = bindings
        .slice(0, 5)
        .map((item) => `#会话${item.session_id}`)
        .join('、')
      return {
        sessionId: bindings[0]!.session_id,
        isNew: false,
        isCommand: true,
        commandResult: {
          type: 'error',
          message: `当前对话有多个活跃会话，请带上目标会话编号：${tips}`,
        },
      }
    }
  }

  // ── Web 前端负责持有当前 sessionId；0 表示下一条消息创建新会话 ──
  if (ctx.sessionId && ctx.sessionId > 0) {
    const row = clawDb.findChatSessionById(ctx.sessionId)
    if (
      row &&
      row.tenant_id === tenantId &&
      row.user_id === userId &&
      row.agent_id === agentId
    ) {
      bindChannelSession(ctx, ctx.sessionId)
      return { sessionId: ctx.sessionId, isNew: false, isCommand: false }
    }
  }

  if (channelId === 0) {
    const sessionId = createNewSession(
      tenantId,
      userId,
      agentId,
      channelId,
      '',
      text || undefined
    )
    return { sessionId, isNew: true, isCommand: false }
  }

  // 新建 session
  const sessionId = createNewSession(
    tenantId,
    userId,
    agentId,
    channelId,
    '',
    text || undefined
  )
  bindChannelSession(ctx, sessionId)
  return { sessionId, isNew: true, isCommand: false }
}

// ─── LLM 标题生成（fire-and-forget）─────────────────────────────────────────

function _generateSessionTitleAsync(
  sessionId: number,
  text: string,
  agentId: number,
  tenantId: number,
  userId: number
): void {
  getModelConfigList(userId, tenantId, 'default')
    .then((modelConfigList) => {
      return modelCall({
        tenantId,
        userId,
        biz: 'Session',
        bizId: String(sessionId),
        modelConfigList,
        systemPrompt:
          '你是会话标题生成助手。根据用户首条消息，生成一个简洁的会话标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
        userPrompt: text.slice(0, 500),
        temperature: 0.3,
        maxRetry: 1,
      })
    })
    .then((result) => {
      const title =
        result.type === 'text' ? result.content.trim().slice(0, 50) : ''
      if (title) {
        clawDb.updateChatSession(sessionId, { title })
        logger.debug({ sessionId, title }, 'Session title generated')
        eventBus.emit('claw:session:titleUpdated', {
          sessionId,
          agentId,
          title,
        })
        writeSessionLogEvent(sessionId, {
          type: 'session_title',
          ts: new Date().toISOString(),
          title,
        })
      }
    })
    .catch((err) => {
      logger.warn({ err, sessionId }, 'Failed to generate session title')
    })
}
