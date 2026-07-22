/**
 * claw gateway: manages all TelegramAdapters and coordinates agent lifecycle.
 * Acts as the central hub between agents and their Telegram bots.
 *
 * Responsibilities:
 * - Start / stop individual member bots
 * - Route proactive messages to the right adapter
 * - Monitor overall system health
 * - Publish lifecycle and message events on eventBus
 * - Resolve and own session lifecycle for all incoming messages
 *
 * Event-driven flow:
 *   eventBus 'claw:message:incoming'  ─► (gateway) calls processMessage()
 *   gateway                         ─► emits 'claw:message:typing'  (adapter sends typing action)
 *   gateway                         ─► emits 'claw:message:outgoing' (adapter sends the reply)
 *   gateway                         ─► emits 'claw:agent:started' / 'claw:agent:stopped'
 *   gateway                         ─► emits 'claw:bot:error'
 */

import { TelegramAdapter } from '../channel/telegram/index.js'
import type {
  AdapterStatus,
  ClawMessage,
  Agent,
  AgentContext,
} from '../types/index.js'
import { clawMessage } from '../types/index.js'
import { agentManager } from '../agent/index.js'
import { getAgentLogger } from '../utils/logger.js'
import {
  eventBus,
  type IncomingMessageEvent,
  type OutgoingMessageEvent,
  type TypingEvent,
} from '../event/eventBus.js'
import {
  abortAgentLoop,
  hasPendingRounds,
  isAgentLoopRunning,
} from './model.js'
import { getUserLang } from '../../../backend/src/locale/index.js'
import { createLogger } from './logger.js'
import { handleAgentTurn } from './agentTurnService.js'

import {
  detectCancelIntent,
  detectContinueIntent,
} from '../../../backend/src/agent/util/cancelContinueIntent.js'

const logger = createLogger('gateway')

export class BotGateway {
  /** Active Telegram adapters keyed by agentId */
  private adapters = new Map<number, TelegramAdapter>()

  constructor() {
    // Subscribe to incoming messages emitted by channel adapters
    eventBus.on('claw:message:incoming', (evt) => this._handleIncoming(evt))
    // Route outgoing messages and typing indicators to the correct per-agent adapter
    eventBus.on('claw:message:outgoing', (evt) => this._dispatchOutgoing(evt))
    eventBus.on('claw:message:typing', (evt) => this._dispatchTyping(evt))
  }

  // ─── Incoming message handler ─────────────────────────────────────────────
  private _dispatchOutgoing(evt: OutgoingMessageEvent): void {
    if (evt.source === 'web' || evt.source === 'task_job') return
    const adapter = this.adapters.get(evt.agentId)
    if (!adapter) return
    adapter.deliverOutgoing(evt.chatId, evt.content.text ?? '')
  }

  private _dispatchTyping(evt: TypingEvent): void {
    const adapter = this.adapters.get(evt.agentId)
    if (!adapter) return
    adapter.deliverTyping(evt.chatId)
  }
  /**
   * Central handler for ALL incoming messages regardless of source (channel, web, cron …).
   * Emits typing → runs Model agentic loop → emits outgoing reply (or error).
   * Source is propagated from the incoming event so each channel listener can filter its own replies.
   */
  private async _handleIncoming(evt: IncomingMessageEvent): Promise<void> {
    // cron、task_job、agent_call 来源自行调用 AgentTurnService；
    // if they emit message:incoming it is only for DB persistence via agentLog.ts.
    if (['cron', 'task_job', 'agent_call'].includes(evt.source ?? '')) {
      return
    }

    const { agentId, chatId, content, channelId, userId } = evt

    let agent = agentManager.get(agentId)
    if (!agent) {
      // 找不到目标 agent，转交 supervisor 接管
      const supervisor = agentManager
        .listAll()
        .find((m) => m.roleName === 'supervisor')
      if (!supervisor) {
        logger.warn(
          `message:incoming for unknown agent ${agentId} — ignoring (no supervisor found)`
        )
        return
      }
      logger.warn(
        `message:incoming for unknown agent ${agentId} — routing to supervisor`
      )
      agent = supervisor
    }
    if (!agent) {
      return
    }

    // Use the actual agent's id for all downstream events (may differ from incoming agentId
    // if the original agent was not found and we routed to supervisor).
    const effectiveAgentId = agent.id

    // Create agent logger early so intent detection logs go to logs/session/ as well.
    const sessionId = evt.sessionId ?? 0
    const agentLogger = getAgentLogger(
      agent.roleName,
      agent.id,
      String(sessionId)
    )

    // ── Continuation / cancel intent ──────────────────────────────────────
    // Applies to all non-background sources (cron/agent_call already returned above).
    if (evt.source !== 'task_job') {
      const text = evt.content.text ?? ''

      // Only detect continue intent when there are actually pending rounds to resume.
      if (hasPendingRounds(effectiveAgentId, chatId, sessionId)) {
        const continueResult = await detectContinueIntent(
          text,
          evt.source === 'web' ? evt.userId : agent.userId,
          agent.tenantId,
          { logger: agentLogger }
        )
        if (continueResult.shouldContinue) {
          eventBus.emit('claw:agent:continueRounds', {
            agentId: effectiveAgentId,
            chatId,
            channelId,
            sessionId,
          })
          return
        }
      }

      if (isAgentLoopRunning(effectiveAgentId, chatId)) {
        // Fast-path: /stop command directly aborts without AI inference
        if (text.trim() === '/stop') {
          abortAgentLoop(effectiveAgentId, chatId)
          return
        }
        const contextUserForCancel =
          evt.source === 'web' ? evt.userId : agent.userId
        const cancelResult = await detectCancelIntent(
          text,
          contextUserForCancel,
          agent.tenantId,
          { logger: agentLogger }
        )
        if (cancelResult.shouldCancel && cancelResult.confidence >= 0.7) {
          abortAgentLoop(effectiveAgentId, chatId)
        }
        return
      }
    }

    // Signal typing immediately (non-blocking) — skip for background task_job
    if (evt.source !== 'task_job') {
      eventBus.emit('claw:message:typing', {
        agentId: effectiveAgentId,
        chatId,
        channelId,
      })
    }

    const contextUserId = evt.source === 'web' ? evt.userId : agent.userId
    const agentContext: AgentContext = {
      logger: agentLogger,
      tenantId: agent.tenantId,
      userId: contextUserId,
      agentId: agent.id,
      sessionId,
      ...(evt.taskId ? { taskId: evt.taskId } : {}),
    }

    // Propagate source and correlationId so each channel listener can match its own messages.
    const source = evt.source ?? 'channel'
    const { correlationId } = evt

    // Run the agentic loop asynchronously — fire-and-forget; replies surface via message:outgoing
    ;(async () => {
      try {
        const result = await handleAgentTurn({
          source: evt.source === 'task_job' ? 'task' : 'session',
          tenantId: agent.tenantId,
          userId: contextUserId,
          agentId: effectiveAgentId,
          sessionId,
          taskId: evt.taskId,
          channelId,
          chatId,
          content,
        })

        if (result.type === 'paused') {
          if (evt.source === 'task_job' && (evt.taskId ?? 0) > 0) {
            eventBus.emit('claw:task:paused', {
              taskId: evt.taskId!,
              agentId: effectiveAgentId,
              sessionId: result.sessionId,
            })
          }
          return
        }

        const replyText =
          result.type === 'aborted'
            ? result.text
            : result.type === 'failed'
              ? result.error
              : result.text
        eventBus.emit('claw:message:outgoing', {
          agentId: effectiveAgentId,
          chatId,
          content: clawMessage.text(replyText),
          userId,
          isError: result.type === 'failed',
          channelId,
          source,
          correlationId,
          sessionId: result.sessionId,
          agentContext,
          dbContent: result.type === 'completed' ? result.dbContent : undefined,
        })
      } catch (err) {
        const rawErrorMsg = err instanceof Error ? err.message : String(err)
        const isNotConfigured =
          rawErrorMsg === 'Model.NotConfigured' ||
          rawErrorMsg === 'Model.CallFailed'
        const userLangErr = await getUserLang(agent.tenantId, contextUserId)
        const isZhErr = userLangErr !== 'en-US'
        const errorMsg = isNotConfigured
          ? isZhErr
            ? '请先前往「设置 → 模型」配置可用的 AI 模型后再试。'
            : 'Please configure an AI model in Settings → Model before proceeding.'
          : rawErrorMsg.length > 200
            ? rawErrorMsg.slice(0, 200) + '...'
            : rawErrorMsg
        agentContext.logger.error(
          { err },
          `processMessage failed for ${agent.title} chat=${chatId}`
        )
        eventBus.emit('claw:bot:error', {
          agentId: effectiveAgentId,
          chatId,
          error: errorMsg,
        })
        eventBus.emit('claw:message:outgoing', {
          agentId: effectiveAgentId,
          chatId,
          content: clawMessage.text(errorMsg),
          userId,
          isError: true,
          channelId,
          source,
          correlationId,
          sessionId,
          agentContext,
        })
      }
    })()
  }

  // ─── Member lifecycle ─────────────────────────────────────────────────────

  /**
   * Start a bot for a specific agent.
   * Validates the token, registers handlers, and begins long-polling.
   */
  async startAgent(agent: Agent): Promise<void> {
    if (this.adapters.has(agent.id)) {
      logger.warn(`Agent ${agent.title} (${agent.id}) is already running`)
      return
    }

    logger.info(
      `Starting bot for agent "${agent.title}" (role: ${agent.roleName})`
    )

    const adapter = new TelegramAdapter(agent)

    // Validate token before committing
    try {
      await adapter.validate()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      logger.error(`Token validation failed for "${agent.title}": ${msg}`)
      throw new Error(`Invalid Telegram token for "${agent.title}": ${msg}`)
    }

    await adapter.start()
    this.adapters.set(agent.id, adapter)
    agentManager.setActive(agent.id, true)

    eventBus.emit('claw:agent:started', {
      agentId: agent.id,
      agentTitle: agent.title,
    })
    logger.info(`✅ Agent "${agent.title}" is now running`)
  }

  /**
   * Stop a specific agent's bot.
   */
  async stopAgent(agentId: number): Promise<void> {
    const adapter = this.adapters.get(agentId)
    if (!adapter) {
      logger.warn(`No active adapter found for agent ${agentId}`)
      return
    }

    const agent = agentManager.get(agentId)
    const agentTitle = agent?.title ?? String(agentId)

    await adapter.stop()
    this.adapters.delete(agentId)
    agentManager.setActive(agentId, false)

    eventBus.emit('claw:agent:stopped', {
      agentId: agentId,
      agentTitle: agentTitle,
    })
    logger.info(`Agent "${agentTitle}" stopped`)
  }

  /**
   * Start all registered agents.
   * Failed starts are logged but do not abort the others.
   */
  async startAll(): Promise<void> {
    const agents = agentManager.listAll()
    logger.info(`Starting ${agents.length} agents...`)

    const results = await Promise.allSettled(
      agents.map((w) => this.startAgent(w))
    )

    const failed = results.filter((r) => r.status === 'rejected').length
    const started = results.length - failed
    logger.info(`Gateway ready: ${started} started, ${failed} failed`)
  }

  /**
   * Stop all running bots gracefully.
   */
  async stopAll(): Promise<void> {
    const agentIds = [...this.adapters.keys()]
    logger.info(`Stopping ${agentIds.length} agents...`)

    await Promise.allSettled(agentIds.map((id) => this.stopAgent(id)))
    logger.info('All bots stopped')
  }

  // ─── Proactive messaging ──────────────────────────────────────────────────

  /**
   * Send a proactive message to a specific chat through a member's bot.
   * For reactive replies triggered by the Model loop use eventBus 'claw:message:outgoing' instead.
   */
  async sendMessage(
    agentId: number,
    chatId: number,
    content: ClawMessage
  ): Promise<void> {
    const adapter = this.adapters.get(agentId)
    if (!adapter) {
      throw new Error(`No active adapter for agent ${agentId}`)
    }
    const agent = agentManager.get(agentId)
    if (!agent) {
      throw new Error(`No agent found for agentId ${agentId}`)
    }
    await adapter.sendMessage(chatId, content.text ?? '')
    const agentContext: AgentContext = {
      logger: getAgentLogger(agent.roleName, agent.id, '0'),
      tenantId: agent.tenantId,
      userId: agent.userId,
      agentId: agent.id,
      sessionId: 0,
    }
    eventBus.emit('claw:message:outgoing', {
      agentId,
      chatId,
      sessionId: agentContext.sessionId,
      content,
      userId: agent.userId,
      source: 'channel',
      agentContext,
    })
  }

  // ─── Health / observability ───────────────────────────────────────────────

  /**
   * Get the status of all running adapters.
   */
  getStatuses(): AdapterStatus[] {
    return [...this.adapters.values()].map((a) => a.getStatus())
  }

  /**
   * Print a human-readable health report.
   */
  healthReport(): string {
    const statuses = this.getStatuses()
    if (statuses.length === 0) {
      return '⚠️  No active bots'
    }
    const lines = statuses.map((s) => {
      const icon = s.running ? '🟢' : '🔴'
      const bot = s.botUsername ? `@${s.botUsername}` : '(no username)'
      const last = s.lastActivity
        ? s.lastActivity.toLocaleTimeString()
        : 'never'
      return `  ${icon} ${s.agentTitle} — ${bot} | errors: ${s.errorCount} | last: ${last}`
    })
    return `claw Gateway Status (${statuses.length} bots):\n${lines.join('\n')}`
  }
}

/** Singleton gateway */
export const botGateway = new BotGateway()
