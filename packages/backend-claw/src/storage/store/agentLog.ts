import { z } from 'zod'
import { modelCall } from '../../../../backend/src/model/model/index.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { getModelConfigList } from '../../../../backend/src/utils/setting.js'
import { agentManager } from '../../agent/index.js'
import type {
  IncomingMessageEvent,
  MaxRoundsReachedEvent,
  OutgoingMessageEvent,
  ToolEndEvent,
  ToolProgressEvent,
  ToolStartEvent,
  WorkflowEndEvent,
  WorkflowExecuteLogReadyEvent,
} from '../../event/eventBus.js'
import { eventBus } from '../../event/eventBus.js'
import { createLogger } from '../../kernel/logger.js'
import { getClawWorkflowStore } from '../workflowStore.js'
import {
  buildToolEndContent,
  buildWorkflowExecuteContent,
  contentToParts,
  getWorkflowNameFromMeta,
  nowMessageTs,
  parseWorkflowExecuteResult,
} from './agentMessageContent.js'
import {
  insertAgentTurn,
  updateAgentTurn,
  upsertAgentMessagePart,
} from './agentTurnService.js'
import { clawDb } from './index.js'
import { writeSessionLogEvent } from './sessionLogWriter.js'
import type { AgentMessageContent, AgentMessagePart } from './types.js'

const logger = createLogger('agent-log')

function nowTimestamp(): string {
  return nowMessageTs()
}

function emitAgentMessageUpdated(input: {
  agentId: number
  sessionId: number
  msgId: number
  content: AgentMessageContent
}): void {
  void eventBus.emit('claw:agentMessage:updated', input)
}

function resolveUserId(
  userId: unknown,
  channel: 'incoming' | 'outgoing',
  agentId: number,
  chatId: number
): number | null {
  const parsed = Number(userId)
  if (Number.isInteger(parsed) && parsed > 0) return parsed
  logger.warn(
    { userId, agentId, chatId },
    `Missing valid userId for ${channel} agent-log event`
  )
  return null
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

function attachAuditReview(content: AgentMessageContent): AgentMessageContent {
  const auditId = Number(
    content.actionView?.data?.auditId ?? content.meta?.auditId ?? 0
  )
  if (!Number.isInteger(auditId) || auditId <= 0 || content.review)
    return content
  const audit = clawDb.findAgentAuditById(auditId)
  if (!audit) return content
  const auditContent = safeJsonParse(
    audit.content,
    {} as { summary?: string },
    'agentLog.auditContent'
  )
  return {
    ...content,
    review: {
      id: audit.id,
      type: 'code',
      title: content.actionView?.label ?? '代码审核',
      summary: auditContent.summary ?? '',
      status: audit.status,
    },
  }
}

// ─── Asks 答案自动解析 ────────────────────────────────────────────────────────

const AsksAnswerSchema = z.object({
  answers: z.array(
    z.object({
      index: z.number().describe('asks 数组中的下标（0-based）'),
      answered: z.string().describe('用户选择或输入的答案文本'),
    })
  ),
})

/**
 * 在用户消息持久化后，查找该 session 最近一条含未回答 asks 的 assistant 消息，
 * 解析用户回复并回写 answered 字段。
 * - 单问题：规则匹配（选项文本相似度 / 序号）
 * - 多问题：LLM 抽取
 */
export async function resolveAsksAnswers(
  sessionId: number,
  agentId: number,
  userText: string,
  tenantId: number,
  userId: number
): Promise<void> {
  if (!sessionId || !userText.trim()) return
  try {
    // 查找最近 20 条消息，找最后一条含未回答 asks 的 assistant 消息
    const { rows } = clawDb.listAgentMessagesBefore(
      tenantId,
      userId,
      agentId,
      20,
      undefined,
      sessionId
    )
    // 找最后一条 assistant 消息且含 asks 且有未回答项
    let targetRow: (typeof rows)[0] | undefined
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i]
      if (r.role !== 'assistant') continue
      const asks = (r.content as AgentMessageContent).asks
      if (asks && asks.length > 0 && asks.some((a) => !a.answered)) {
        targetRow = r
        break
      }
    }
    if (!targetRow) return

    const content = targetRow.content as AgentMessageContent
    const asks = content.asks!
    const text = userText.trim()

    let answered: string[]

    if (asks.length === 1) {
      // 单问题：规则匹配
      const ask = asks[0]!
      const options = (ask.options ?? []).map((o) =>
        typeof o === 'string' ? o : ((o as any).label ?? '')
      )
      // 尝试序号匹配（"1"、"①" 等）
      const numMatch = text.match(/^[①②③④⑤1-9]/)
      if (numMatch) {
        const idx = '①②③④⑤'.indexOf(text[0]!)
        const num = idx >= 0 ? idx : parseInt(text[0]!) - 1
        if (num >= 0 && num < options.length) {
          answered = [options[num]!]
        } else {
          answered = [text]
        }
      } else {
        // 尝试选项文本完全匹配（忽略大小写）
        const lowerText = text.toLowerCase()
        const matched = options.find((o) => o.toLowerCase() === lowerText)
        answered = [matched ?? text]
      }
    } else {
      // 多问题：LLM 抽取
      const modelConfigList = await getModelConfigList(
        userId,
        tenantId,
        'router'
      )
      const questionsDesc = asks
        .map(
          (a, i) =>
            `Q${i + 1}: ${a.question}（选项：${(a.options ?? []).map((o) => (typeof o === 'string' ? o : (o as any).label)).join('、')}）`
        )
        .join('\n')
      const result = await modelCall({
        tenantId,
        userId,
        biz: 'AsksExtract',
        bizId: String(sessionId),
        modelConfigList,
        temperature: 0.1,
        context: 'resolve_asks_answers',
        systemPrompt: `从用户回复中提取每个问题的答案。若用户未明确回答某题，用空字符串。`,
        userPrompt: `问题列表：\n${questionsDesc}\n\n用户回复：${text}`,
        schema: AsksAnswerSchema,
      })
      if (result.type === 'json') {
        const data = result.data as z.infer<typeof AsksAnswerSchema>
        answered = asks.map((_, i) => {
          const found = data.answers.find((a) => a.index === i)
          return found?.answered ?? ''
        })
      } else {
        answered = asks.map(() => text)
      }
    }

    // 回写 answered
    const updatedAsks = asks.map((ask, i) => ({
      ...ask,
      answered: answered[i] ?? '',
    }))
    const updatedContent: AgentMessageContent = {
      ...content,
      asks: updatedAsks,
    }
    clawDb.updateAgentMessage(targetRow.id, updatedContent)

    // 广播更新后的消息给所有订阅该 agent 的渠道
    void eventBus.emit('claw:asks:answered', {
      agentId,
      sessionId,
      msgId: targetRow.id,
      content: updatedContent,
    })
  } catch (err) {
    logger.warn({ err }, 'resolveAsksAnswers failed')
  }
}

function upsertTurnPart(input: {
  ctx: TurnContext
  messageId: number
  partId: string
  seq: number
  content: AgentMessagePart
}): void {
  if (!input.ctx.turnId || !input.messageId) return
  upsertAgentMessagePart({
    tenantId: input.ctx.tenantId,
    userId: input.ctx.userId,
    agentId: input.ctx.agentId,
    sessionId: input.ctx.sessionId,
    turnId: input.ctx.turnId,
    messageId: input.messageId,
    partId: input.partId,
    seq: input.seq,
    type: input.content.type,
    status: String(input.content.status ?? ''),
    content: input.content,
  })
}

// ─── Per-turn context（仅存当前轮次索引，不再缓存工具状态）────────────────────

interface TurnContext {
  agentId: number
  tenantId: number
  userId: number
  sessionId: number
  source: string
  userText: string
  turnId: number
  userMessageId: number
  assistantMessageId: number
  nextPartSeq: number
  partSeqById: Map<string, number>
}

const turnMap = new Map<string, TurnContext>()

function turnKey(agentId: number, chatId: number): string {
  return `${agentId}:${chatId}`
}

// ─── Listeners ────────────────────────────────────────────────────────────────

export function initAgentLog(): void {
  // ── Incoming: persist user message + init turn context ────────────────────
  eventBus.on('claw:message:incoming', (evt: IncomingMessageEvent) => {
    try {
      // ask_response：只更新 ask 答案，不创建 user message / turn
      if (evt.source === 'ask_response') {
        const agentId = evt.agentId
        const agent = agentManager.get(agentId)
        if (!agent) return
        const userId = resolveUserId(
          evt.userId,
          'incoming',
          agentId,
          evt.chatId
        )
        if (userId == null) return
        const sessionId = evt.sessionId ?? 0
        if (sessionId > 0 && evt.content.text) {
          void resolveAsksAnswers(
            sessionId,
            agentId,
            evt.content.text,
            agent.tenantId,
            userId
          )
        }
        return
      }

      const agentId = evt.agentId
      const agent = agentManager.get(agentId)
      if (!agent) {
        logger.warn({ agentId }, 'Missing agent for incoming agent-log event')
        return
      }
      const userId = resolveUserId(evt.userId, 'incoming', agentId, evt.chatId)
      if (userId == null) return

      const turn = insertAgentTurn({
        tenantId: agent.tenantId,
        userId,
        agentId,
        sessionId: evt.sessionId ?? 0,
        source: evt.source ?? 'channel',
      })
      const content: AgentMessageContent = {
        role: 'user',
        turnId: turn.id,
        text: evt.content.text ?? undefined,
        images: evt.content.image?.url ? [evt.content.image.url] : undefined,
        source: evt.source ?? 'channel',
        timestamp: nowTimestamp(),
      }
      const row = clawDb.insertAgentMessage({
        tenantId: agent.tenantId,
        userId,
        agentId,
        sessionId: evt.sessionId ?? 0,
        turnId: turn.id,
        role: 'user',
        content,
      })
      const assistantRow = clawDb.insertAgentMessage({
        tenantId: agent.tenantId,
        userId,
        agentId,
        sessionId: evt.sessionId ?? 0,
        turnId: turn.id,
        role: 'assistant',
        status: 'streaming',
        content: {
          role: 'assistant',
          turnId: turn.id,
          parts: [],
          source: evt.source ?? 'channel',
          timestamp: nowTimestamp(),
        },
      })
      updateAgentTurn(turn.id, {
        userMessageId: row.id,
        assistantMessageId: assistantRow.id,
      })
      const ctx: TurnContext = {
        agentId,
        tenantId: agent.tenantId,
        userId,
        sessionId: evt.sessionId ?? 0,
        source: evt.source ?? 'channel',
        userText: evt.content.text ?? '',
        turnId: turn.id,
        userMessageId: row.id,
        assistantMessageId: assistantRow.id,
        nextPartSeq: 1,
        partSeqById: new Map(),
      }
      turnMap.set(turnKey(agentId, evt.chatId), ctx)
      for (const [idx, part] of contentToParts(content).entries()) {
        upsertTurnPart({
          ctx,
          messageId: row.id,
          partId: `user-${idx + 1}`,
          seq: idx + 1,
          content: part,
        })
      }
      // Also write to session JSON Lines file
      writeSessionLogEvent(evt.sessionId ?? 0, {
        type: 'message',
        ts: new Date().toISOString(),
        role: 'user',
        msgId: row.id,
        text: evt.content.text || undefined,
        content: content as unknown as Record<string, unknown>,
      })

      if (evt.correlationId) {
        void eventBus.emit('claw:message:accepted', {
          correlationId: evt.correlationId,
          messageId: row.id,
          sessionId: evt.sessionId ?? 0,
          agentId,
        })
      }

      // 异步解析并回写 asks 答案（不阻塞主流程）
      const sessionId = evt.sessionId ?? 0
      if (sessionId > 0 && evt.content.text) {
        void resolveAsksAnswers(
          sessionId,
          agentId,
          evt.content.text,
          agent.tenantId,
          userId
        )
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to log incoming message')
    }
  })

  // ── Tool start: create stage message, write claw_agent_tool with msg_id ──
  eventBus.on('claw:tool:start', (evt: ToolStartEvent) => {
    try {
      if (evt.source === 'workflow') return
      if (evt.toolName === 'asks') return
      // 外部 agent 的执行进度通过流式文本展示，不持久化 tool 卡片
      if (evt.toolName === 'externalAgent') return
      const isWorkflowExecute = evt.toolName === 'workflow_execute'
      const key = turnKey(evt.agentId, evt.chatId)
      let ctx = turnMap.get(key)
      if (!ctx) {
        const agent = agentManager.get(evt.agentId)
        if (!agent) return
        const turn = insertAgentTurn({
          tenantId: agent.tenantId,
          userId: agent.userId,
          agentId: evt.agentId,
          sessionId: evt.sessionId ?? 0,
          source: 'channel',
        })
        const assistantRow = clawDb.insertAgentMessage({
          tenantId: agent.tenantId,
          userId: agent.userId,
          agentId: evt.agentId,
          sessionId: evt.sessionId ?? 0,
          turnId: turn.id,
          role: 'assistant',
          status: 'streaming',
          content: {
            role: 'assistant',
            turnId: turn.id,
            parts: [],
            source: 'channel',
            timestamp: nowTimestamp(),
          },
        })
        updateAgentTurn(turn.id, { assistantMessageId: assistantRow.id })
        ctx = {
          agentId: evt.agentId,
          tenantId: agent.tenantId,
          userId: agent.userId,
          sessionId: evt.sessionId ?? 0,
          source: 'channel',
          userText: '',
          turnId: turn.id,
          userMessageId: 0,
          assistantMessageId: assistantRow.id,
          nextPartSeq: 1,
          partSeqById: new Map(),
        }
        turnMap.set(key, ctx)
      }
      const sessionId =
        evt.sessionId && evt.sessionId > 0 ? evt.sessionId : ctx.sessionId

      const params = evt.params ?? {}
      const action =
        typeof params['action'] === 'string' ? params['action'] : undefined
      const reasoning =
        typeof params['reasoning'] === 'string'
          ? params['reasoning']
          : undefined
      const detailParams: Record<string, unknown> = { ...params }
      if (reasoning) delete detailParams['reasoning']

      const label = action ? `${evt.toolName}.${action}` : evt.toolName
      const title = reasoning || label
      const meta: Record<string, any> = {
        toolCallId: evt.toolCallId,
        toolName: evt.toolName,
        label,
      }
      if (Object.keys(detailParams).length > 0) {
        meta.detail = JSON.stringify(detailParams).slice(0, 500)
      }

      // 1. 先创建消息，拿到 msg_id
      let msgId = 0
      try {
        const source = ctx.source as AgentMessageContent['source']
        const content = isWorkflowExecute
          ? buildWorkflowExecuteContent({
              name: getWorkflowNameFromMeta(meta),
              title: getWorkflowNameFromMeta(meta),
              status: 'running',
              meta,
              source,
            })
          : ({
              role: 'assistant',
              turnId: ctx.turnId,
              stage: { title, status: 'running' },
              meta,
              source,
              timestamp: nowTimestamp(),
            } as AgentMessageContent)
        const row = clawDb.insertAgentMessage({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          agentId: evt.agentId,
          sessionId,
          turnId: ctx.turnId,
          role: 'assistant',
          content,
        })
        msgId = row.id
        const part = contentToParts(content)[0]
        if (part) {
          const seq = ctx.nextPartSeq++
          ctx.partSeqById.set(evt.toolCallId, seq)
          upsertTurnPart({
            ctx,
            messageId: ctx.assistantMessageId,
            partId: evt.toolCallId,
            seq,
            content: part,
          })
        }
      } catch (err) {
        logger.warn({ err }, 'Failed to insert tool stage message')
      }

      // 2. 写入 claw_agent_tool，带上 msg_id、title、meta
      try {
        clawDb.insertAgentTool({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          agentId: evt.agentId,
          sessionId,
          toolCallId: evt.toolCallId,
          toolName: evt.toolName,
          title,
          meta,
          params: evt.params as Record<string, unknown> | undefined,
          msgId,
        })
      } catch {
        // non-blocking
      }

      // Also write to session JSON Lines file
      writeSessionLogEvent(sessionId, {
        type: 'tool_start',
        ts: new Date().toISOString(),
        toolCallId: evt.toolCallId,
        toolName: evt.toolName,
        title,
        params: evt.params as Record<string, unknown> | undefined,
      })
    } catch (err) {
      logger.warn({ err }, 'Failed to log tool:start')
    }
  })

  // ── Tool end: look up msg_id from claw_agent_tool, update message ─────────
  eventBus.on('claw:tool:end', (evt: ToolEndEvent) => {
    try {
      if (evt.source === 'workflow') return
      if (evt.toolName === 'asks') return
      if (evt.toolName === 'externalAgent') return
      const toolRow = clawDb.findAgentToolByCallId(evt.toolCallId)
      if (toolRow && toolRow.msg_id > 0) {
        try {
          const ctx = turnMap.get(turnKey(evt.agentId, evt.chatId))
          // 从表里读 title 和 meta，无需内存缓存
          const parsedMeta = safeJsonParse(
            toolRow.meta,
            undefined,
            'agentLog.meta'
          ) as Record<string, any> | undefined
          const workflowResult =
            evt.toolName === 'workflow_execute'
              ? parseWorkflowExecuteResult(evt.result)
              : null
          const source = (ctx?.source ??
            'channel') as AgentMessageContent['source']
          const updatedContent = buildToolEndContent(
            evt,
            toolRow.title,
            toolRow.tool_name,
            workflowResult,
            parsedMeta,
            source
          )
          clawDb.updateAgentMessage(toolRow.msg_id, updatedContent)
          if (ctx?.turnId && ctx.assistantMessageId) {
            const part = contentToParts(updatedContent)[0]
            if (part) {
              upsertTurnPart({
                ctx,
                messageId: ctx.assistantMessageId,
                partId: evt.toolCallId,
                seq: ctx.partSeqById.get(evt.toolCallId) ?? ctx.nextPartSeq++,
                content: part,
              })
            }
          }
          emitAgentMessageUpdated({
            agentId: evt.agentId,
            sessionId: toolRow.session_id ?? ctx?.sessionId ?? 0,
            msgId: toolRow.msg_id,
            content: updatedContent,
          })
        } catch (err) {
          logger.warn({ err }, 'Failed to update tool stage message')
        }
      }

      // 更新 claw_agent_tool 状态
      try {
        if (toolRow) {
          clawDb.updateAgentTool(toolRow.id, {
            status: evt.success ? 'success' : 'error',
            durationMs: evt.durationMs,
            result: (evt.result ?? '').slice(0, 2000),
          })
        }
      } catch {
        // non-blocking
      }

      // Also write to session JSON Lines file
      writeSessionLogEvent(toolRow?.session_id ?? evt.sessionId, {
        type: 'tool_end',
        ts: new Date().toISOString(),
        toolCallId: evt.toolCallId,
        toolName: evt.toolName,
        success: evt.success,
        durationMs: evt.durationMs,
        result: evt.result ? evt.result.slice(0, 2000) : undefined,
      })
    } catch (err) {
      logger.warn({ err }, 'Failed to log tool:end')
    }
  })

  eventBus.on(
    'claw:workflowExecute:logReady',
    (evt: WorkflowExecuteLogReadyEvent) => {
      try {
        const toolRow = clawDb.findAgentToolByCallId(evt.toolCallId)
        if (!toolRow || toolRow.msg_id <= 0) return
        const parsedMeta = safeJsonParse(
          toolRow.meta,
          undefined,
          'agentLog.workflowExecuteLogReadyMeta'
        ) as Record<string, any> | undefined
        const ctx = turnMap.get(turnKey(evt.agentId, 0))
        const content = buildWorkflowExecuteContent({
          name: evt.workflowName,
          title: evt.workflowTitle || evt.workflowName,
          status: evt.status,
          logId: evt.logId,
          summary: evt.summary,
          meta: parsedMeta,
          source: (ctx?.source ?? 'web') as AgentMessageContent['source'],
        })
        clawDb.updateAgentMessage(toolRow.msg_id, content)
        if (ctx?.turnId && ctx.assistantMessageId) {
          const part = contentToParts(content)[0]
          if (part) {
            upsertTurnPart({
              ctx,
              messageId: ctx.assistantMessageId,
              partId: evt.toolCallId,
              seq: ctx.partSeqById.get(evt.toolCallId) ?? ctx.nextPartSeq++,
              content: part,
            })
          }
        }
        emitAgentMessageUpdated({
          agentId: evt.agentId,
          sessionId: evt.sessionId,
          msgId: toolRow.msg_id,
          content,
        })
        // Also write to session JSON Lines file
        writeSessionLogEvent(evt.sessionId, {
          type: 'workflow',
          ts: new Date().toISOString(),
          workflowName: evt.workflowName,
          status: evt.status,
          logId: evt.logId,
        })
      } catch (err) {
        logger.warn({ err }, 'Failed to update workflow_execute log card')
      }
    }
  )

  // ── Tool progress: append logs to claw_agent_tool only ────────────────────
  eventBus.on('claw:tool:progress', (evt: ToolProgressEvent) => {
    try {
      if (evt.meta?.source === 'workflow') return
      if (evt.toolName === 'externalAgent') return
      if (evt.stepContent) {
        try {
          const logLine = `[${evt.stepStatus}] ${evt.stepTitle}${evt.stepContent ? ': ' + evt.stepContent.slice(0, 500) : ''}`
          clawDb.appendAgentToolLog(evt.toolCallId, logLine)
        } catch {
          // non-blocking
        }
      }

      // 写入 session JSONL 文件
      writeSessionLogEvent(evt.sessionId, {
        type: 'tool_progress',
        ts: new Date().toISOString(),
        toolCallId: evt.toolCallId,
        stepTitle: evt.stepTitle,
        stepStatus: evt.stepStatus,
        stepContent: evt.stepContent ?? '',
      })
    } catch (err) {
      logger.warn({ err }, 'Failed to log tool:progress')
    }
  })

  // ── Outgoing: persist assistant reply ─────────────────────────────────────
  eventBus.on('claw:message:outgoing', (evt: OutgoingMessageEvent) => {
    try {
      const agentId = evt.agentId
      const agentObj = agentManager.get(agentId)
      if (!agentObj) {
        logger.warn({ agentId }, 'Missing agent for outgoing agent-log event')
        return
      }
      const userId = resolveUserId(evt.userId, 'outgoing', agentId, evt.chatId)
      if (userId == null) return

      const key = turnKey(agentId, evt.chatId)
      const ctx = turnMap.get(key)
      const userText = ctx?.userText ?? ''
      turnMap.delete(key)

      const content = attachAuditReview(
        evt.dbContent ?? {
          role: 'assistant',
          turnId: ctx?.turnId,
          text: evt.content.text ?? undefined,
          source: evt.source ?? 'channel',
          timestamp: nowTimestamp(),
        }
      )
      const existingAuditAsk = findExistingAuditAskMessage({
        tenantId: agentObj.tenantId,
        userId,
        agentId,
        sessionId: evt.sessionId ?? 0,
        content,
      })
      if (existingAuditAsk) {
        emitAgentMessageUpdated({
          agentId,
          sessionId: evt.sessionId ?? 0,
          msgId: existingAuditAsk.id,
          content: existingAuditAsk.content,
        })
        return
      }
      const msgRow = clawDb.insertAgentMessage({
        tenantId: agentObj.tenantId,
        userId,
        agentId,
        sessionId: evt.sessionId ?? 0,
        turnId: ctx?.turnId,
        role: 'assistant',
        content,
      })
      if (ctx?.turnId && ctx.assistantMessageId) {
        const parts = contentToParts(content)
        for (const [idx, part] of parts.entries()) {
          upsertTurnPart({
            ctx,
            messageId: ctx.assistantMessageId,
            partId: `assistant-${msgRow.id}-${idx + 1}`,
            seq: ctx.nextPartSeq++,
            content: part,
          })
        }
        clawDb.updateAgentMessage(ctx.assistantMessageId, {
          role: 'assistant',
          turnId: ctx.turnId,
          parts: [],
          source: ctx.source as AgentMessageContent['source'],
          timestamp: nowTimestamp(),
        })
        updateAgentTurn(ctx.turnId, {
          status: evt.isError ? 'error' : 'success',
          assistantMessageId: ctx.assistantMessageId,
        })
      }

      if ((evt.sessionId ?? 0) > 0) {
        // Check if session has no title before increment (fallback candidate)
        const hadNoTitle = userText
          ? !clawDb.findChatSessionById(evt.sessionId!)?.title
          : false

        clawDb.incrementChatSessionMessageCount(
          evt.sessionId!,
          userText.slice(0, 100)
        )

        // If fallback title was just set, notify frontend so it doesn't
        // show "新会话" indefinitely
        if (hadNoTitle) {
          const session = clawDb.findChatSessionById(evt.sessionId!)
          if (session?.title) {
            eventBus.emit('claw:session:titleUpdated', {
              sessionId: evt.sessionId!,
              agentId,
              title: session.title,
            })
          }
        }
      }

      // Also write to session JSON Lines file
      writeSessionLogEvent(evt.sessionId ?? 0, {
        type: 'message',
        ts: new Date().toISOString(),
        role: 'assistant',
        msgId: msgRow.id,
        text: evt.content.text || undefined,
        content: evt.dbContent as unknown as
          | Record<string, unknown>
          | undefined,
      })
    } catch (err) {
      logger.warn({ err }, 'Failed to log outgoing message')
    }
  })

  // ── Max rounds reached: mark running tool messages as error via DB ────────
  eventBus.on('claw:agent:maxRoundsReached', (evt: MaxRoundsReachedEvent) => {
    try {
      const ctx = turnMap.get(turnKey(evt.agentId, evt.chatId))
      turnMap.delete(turnKey(evt.agentId, evt.chatId))
      // 查找该 agent+session 下所有 running 的工具记录
      const runningTools = clawDb
        .listAgentTools(ctx?.tenantId ?? 0, ctx?.userId ?? 0, {
          agentId: evt.agentId,
          sessionId: ctx?.sessionId,
        })
        .filter((t) => t.status === 'running')
      for (const tool of runningTools) {
        try {
          clawDb.updateAgentTool(tool.id, {
            status: 'error',
            result: '执行超时',
          })
          if (tool.msg_id > 0) {
            const updatedContent = {
              role: 'assistant',
              stage: {
                title: tool.tool_name,
                status: 'error',
                error: '执行超时',
              },
              source: (ctx?.source ??
                'channel') as AgentMessageContent['source'],
              timestamp: nowTimestamp(),
            } as AgentMessageContent
            clawDb.updateAgentMessage(tool.msg_id, updatedContent)
            emitAgentMessageUpdated({
              agentId: evt.agentId,
              sessionId: tool.session_id ?? ctx?.sessionId ?? 0,
              msgId: tool.msg_id,
              content: updatedContent,
            })
          }
        } catch {
          /* non-blocking */
        }
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to finalize tools on maxRoundsReached')
    }
  })

  eventBus.on('claw:workflow:end', (evt: WorkflowEndEvent) => {
    try {
      const agent = agentManager.get(evt.agentId)
      if (!agent) return
      const rows = clawDb.listRecentAgentMessages(
        agent.tenantId,
        agent.userId,
        evt.agentId,
        50,
        evt.sessionId
      )
      const target = [...rows].reverse().find((row) => {
        const content = safeJsonParse(
          row.content,
          null,
          'agentLog.workflowMessage'
        ) as AgentMessageContent | null
        const sameLog =
          evt.workflowLogId &&
          content?.workflow?.logId &&
          content.workflow.logId === evt.workflowLogId
        const sameName =
          content?.workflow?.name === evt.workflowName &&
          (content.workflow.status === 'running' ||
            content.workflow.status === 'paused')
        return (
          content?.workflow &&
          (sameLog || sameName) &&
          content.workflow.status !== 'success' &&
          content.workflow.status !== 'failed' &&
          content.workflow.status !== 'cancelled'
        )
      })
      if (!target) return
      const content = safeJsonParse(
        target.content,
        null,
        'agentLog.workflowMessage'
      ) as AgentMessageContent | null
      if (!content?.workflow) return
      const workflow = content.workflow
      const workflowRow = workflow.logId
        ? getClawWorkflowStore().workflowLog.get(workflow.logId)
        : undefined
      const status =
        evt.status ||
        (workflowRow?.status === 'error'
          ? 'failed'
          : workflowRow?.status === 'running'
            ? 'success'
            : ((workflowRow?.status ?? 'success') as NonNullable<
                AgentMessageContent['workflow']
              >['status']))
      const updatedContent: AgentMessageContent = {
        ...content,
        workflow: {
          ...workflow,
          status,
        },
        timestamp: nowTimestamp(),
      }
      clawDb.updateAgentMessage(target.id, updatedContent)
      emitAgentMessageUpdated({
        agentId: evt.agentId,
        sessionId: evt.sessionId,
        msgId: target.id,
        content: updatedContent,
      })
      // Also write to session JSON Lines file
      writeSessionLogEvent(evt.sessionId, {
        type: 'workflow',
        ts: new Date().toISOString(),
        workflowName: evt.workflowName,
        status: status ?? evt.status ?? 'success',
        logId: evt.workflowLogId,
      })
    } catch (err) {
      logger.warn({ err }, 'Failed to finalize workflow message')
    }
  })

  logger.info('Agent log listener initialized')
}
