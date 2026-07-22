import { clawMessage } from '../types/index.js'
import {
  eventBus,
  type AuditResolvedEvent,
  type IncomingMessageEvent,
} from '../event/eventBus.js'
import { clawDb } from '../storage/store/index.js'
import { resolveDecision, syncReviewMessageStatus } from './reviewService.js'
import type { AgentAuditRow } from '../storage/store/agentAudit.js'
import { agentManager } from '../agent/index.js'
import {
  classifyReviewByKeywords,
  classifyReviewByLLM,
} from '../utils/reviewClassifier.js'
/**
 * Audit decision is already recorded in claw_agent_audit.status.
 * Workflow resume is handled by the clone mechanism in workflowCoordinator.
 * No need to write to session.data or workflowLog.data.state.paused.
 */

function buildFeedbackText(input: {
  decision: AuditResolvedEvent['decision']
  comment?: string
  comments?: Array<{ file: string; text: string }>
}): string {
  if (input.decision === 'approved') return '审核合并'
  if (input.decision === 'cancelled') return '取消合并'
  const lines = [
    input.comment?.trim(),
    ...(input.comments ?? []).map((item) => `${item.file}：${item.text}`),
  ].filter(Boolean)
  return lines.length > 0
    ? `用户选择继续修改，请基于当前开发分支并根据以下建议继续调整代码：\n${lines.join('\n')}`
    : '用户选择继续修改，请基于当前开发分支重新审视代码实现并调整。'
}

function findPendingAuditForMessage(
  event: IncomingMessageEvent
): AgentAuditRow | undefined {
  if (!event.sessionId) return undefined
  const agent = agentManager.get(event.agentId)
  if (!agent) return undefined
  return clawDb.listAgentAudits(agent.tenantId, event.userId, {
    agentId: event.agentId,
    sessionId: event.sessionId,
    status: 'pending',
    limit: 1,
  })[0]
}

function resolveSourceChannel(
  source: IncomingMessageEvent['source']
): 'web' | 'channel' {
  return source === 'web' ? 'web' : 'channel'
}

function handleResolved(event: AuditResolvedEvent): void {
  const audit = clawDb.findAgentAuditByIdAndUser(event.auditId, event.userId)
  if (!audit) return
  syncReviewMessageStatus(audit, event.decision)
  if (event.emitIncomingMessage === false) return
  void eventBus.emit('claw:message:incoming', {
    agentId: event.agentId,
    chatId: 0,
    content: clawMessage.text(event.feedbackText),
    userId: event.userId,
    messageId: 0,
    timestamp: new Date(),
    channelId: 0,
    source: 'web',
    sessionId: event.sessionId,
    ...(event.taskId ? { taskId: event.taskId } : {}),
  })
}

let initialized = false

export function initAuditEventListener(): void {
  if (initialized) return
  initialized = true
  eventBus.on('claw:message:incoming', async (event) => {
    const text = (event.content.text ?? '').trim()
    if (!text) return

    // Phase 1: Fast keyword pre-check (synchronous, no LLM)
    let decision = classifyReviewByKeywords(text)
    let audit: AgentAuditRow | undefined

    if (decision) {
      // Keyword matched — verify there's a pending audit
      audit = findPendingAuditForMessage(event)
    } else {
      // No keyword match — check for pending audit before LLM
      audit = findPendingAuditForMessage(event)
      if (audit) {
        const agent = agentManager.get(event.agentId)
        if (agent) {
          decision = await classifyReviewByLLM(text, {
            tenantId: agent.tenantId,
            userId: event.userId,
            agent,
          })
        }
      }
    }

    if (!decision || !audit) return

    const parsed = {
      decision,
      comment: decision === 'rejected' ? text : undefined,
    }
    const result = resolveDecision({
      reviewId: audit.id,
      userId: event.userId,
      sessionId: audit.session_id,
      decision: { action: parsed.decision, comment: parsed.comment },
      sourceChannel: resolveSourceChannel(event.source),
    })
    if (!result.success) return
    handleResolved({
      auditId: audit.id,
      tenantId: audit.tenant_id,
      userId: audit.user_id,
      agentId: audit.agent_id,
      sessionId: audit.session_id,
      ...(audit.task_id ? { taskId: audit.task_id } : {}),
      decision: parsed.decision,
      feedbackText: event.content.text ?? buildFeedbackText(parsed),
      emitIncomingMessage: false,
    })
  })
  eventBus.on('claw:audit:feedbackRequested', (input) => {
    const audit = clawDb.findAgentAuditByIdAndUser(input.auditId, input.userId)
    if (!audit || audit.tenant_id !== input.tenantId) return
    const decision = resolveDecision({
      reviewId: input.auditId,
      userId: input.userId,
      sessionId: audit.session_id,
      decision: {
        action: input.decision,
        comment: input.comment,
        comments: input.comments,
      },
      sourceChannel: input.sourceChannel,
    })
    if (!decision.success) return
    const feedbackText = buildFeedbackText(input)
    void eventBus.emit('claw:audit:resolved', {
      auditId: audit.id,
      tenantId: audit.tenant_id,
      userId: audit.user_id,
      agentId: audit.agent_id,
      sessionId: audit.session_id,
      ...(audit.task_id ? { taskId: audit.task_id } : {}),
      decision: input.decision,
      feedbackText,
    })
  })
  eventBus.on('claw:audit:resolved', (event) => {
    handleResolved(event)
  })
}
