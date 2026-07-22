import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { clawDb } from '../storage/store/index.js'
import type { AgentAuditDiffContent } from '../storage/store/agentAudit.js'
import type { AgentAuditRow } from '../storage/store/agentAudit.js'
import type { AgentMessageContent } from '../storage/store/agentMessage.js'
import { eventBus } from '../event/eventBus.js'

export interface ReviewCreateInput {
  type: 'code' | 'document' | 'plan' | 'media'
  title: string
  summary: string
  payload: Record<string, unknown>
  tenantId: number
  userId: number
  sessionId: number
  taskId?: number
  agentId: number
}

export interface ReviewDecision {
  action: 'approved' | 'rejected' | 'cancelled'
  comment?: string
  comments?: Array<{ file: string; text: string }>
}

export interface ChannelDecisionInput {
  sessionId?: number
  reviewId: number
  userId: number
  decision: ReviewDecision
  sourceChannel?: string
  sourceMessageId?: string
}

export function syncReviewMessageStatus(
  audit: AgentAuditRow,
  status: 'approved' | 'rejected' | 'cancelled'
): void {
  const { rows } = clawDb.listAgentMessagesBefore(
    audit.tenant_id,
    audit.user_id,
    audit.agent_id,
    100,
    undefined,
    audit.session_id
  )
  for (const row of rows) {
    const review = row.content.review
    const actionViewAuditId = Number(row.content.actionView?.data?.auditId ?? 0)
    if ((!review || review.id !== audit.id) && actionViewAuditId !== audit.id) {
      continue
    }
    const content: AgentMessageContent = { ...row.content }
    if (review) content.review = { ...review, status }
    if (actionViewAuditId === audit.id) {
      content.actionView = {
        label: row.content.actionView?.label ?? '查看详情',
        data: {
          ...(row.content.actionView?.data ?? {}),
          status,
        },
      }
    }
    clawDb.updateAgentMessage(row.id, content)
    void eventBus.emit('claw:agentMessage:updated', {
      agentId: audit.agent_id,
      sessionId: audit.session_id,
      msgId: row.id,
      content,
    })
  }
}

export function createCodeReview(input: ReviewCreateInput) {
  return clawDb.insertAgentAudit({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    taskId: input.taskId ?? 0,
    sessionId: input.sessionId,
    type: 'diff',
    content: {
      diffs: {},
      summary: input.summary,
      ...input.payload,
    } as AgentAuditDiffContent,
  })
}

export function resolveDecision(
  input: ChannelDecisionInput
): { success: true; status: string } | { success: false; error: string } {
  const audit = clawDb.findAgentAuditByIdAndUser(input.reviewId, input.userId)
  if (!audit) return { success: false, error: 'audit not found' }
  if (input.sessionId != null && audit.session_id !== input.sessionId) {
    return { success: false, error: 'audit session mismatch' }
  }
  if (audit.status !== 'pending') {
    return { success: false, error: 'audit already handled' }
  }

  const status =
    input.decision.action === 'approved'
      ? 'approved'
      : input.decision.action === 'rejected'
        ? 'rejected'
        : 'cancelled'

  if (input.decision.action === 'rejected') {
    const rejectMessage = input.decision.comment?.trim() ?? ''
    const comments = input.decision.comments ?? []
    if (!rejectMessage && comments.length === 0) {
      return { success: false, error: 'reject reason required' }
    }
    const content = safeJsonParse(
      audit.content,
      {} as AgentAuditDiffContent,
      'reviewService.auditContent'
    )
    clawDb.updateAgentAudit(input.reviewId, {
      status,
      content: {
        ...content,
        review: {
          comments,
          rejectMessage,
        },
      },
    })
    return { success: true, status }
  }

  clawDb.updateAgentAudit(input.reviewId, { status })
  return { success: true, status }
}

export function resolveCodeReview(input: {
  auditId: number
  userId: number
  decision: ReviewDecision
}): { success: true; status: string } | { success: false; error: string } {
  return resolveDecision({
    reviewId: input.auditId,
    userId: input.userId,
    decision: input.decision,
  })
}

export function getReviewActionView(input: {
  auditId: number
  title: string
  summary: string
}) {
  return {
    label: input.title,
    data: {
      type: 'review',
      auditId: input.auditId,
      summary: input.summary,
    },
  }
}
