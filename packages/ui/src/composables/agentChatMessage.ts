/**
 * agentChatMessage — Message utilities for Agent Chat.
 *
 * Handles both legacy flat-field messages and new Part-based messages.
 */

import type { AgentMessage, Part } from '../components/AgentChat/types'

function getReviewId(msg: AgentMessage): number {
  // Parts-based lookup
  if (msg.parts) {
    for (const p of msg.parts) {
      if (p.type === 'review') return p.id
      if (p.type === 'actionView' && p.data?.auditId)
        return Number(p.data.auditId)
    }
    return 0
  }
  // Legacy lookup
  const reviewId = Number(msg.review?.id ?? 0)
  if (reviewId > 0) return reviewId
  const actionViewAuditId = Number((msg as any).actionView?.data?.auditId ?? 0)
  return actionViewAuditId > 0 ? actionViewAuditId : 0
}

function getWorkflowKey(msg: AgentMessage): string {
  // Parts-based lookup
  if (msg.parts) {
    for (const p of msg.parts) {
      if (p.type === 'workflow') {
        if (p.logId) return `log:${p.logId}`
        if (p.name) return `name:${p.name}`
      }
    }
    return ''
  }
  // Legacy lookup
  const logId = Number(msg.workflow?.logId ?? 0)
  if (logId > 0) return `log:${logId}`
  const toolCallId = msg.meta?.toolCallId
  if (toolCallId && msg.workflow) return `tool:${toolCallId}`
  if (msg.workflow?.name) return `name:${msg.workflow.name}`
  return ''
}

export function isAgentChatHiddenMessage(msg: AgentMessage): boolean {
  // Parts-based: check if there are any visible parts
  if (msg.parts) {
    const visibleParts = msg.parts.filter(
      (p) => p.type !== 'stage' || !isInternalStagePart(p)
    )
    if (visibleParts.length === 0) return true
    return false
  }
  // Legacy check
  if (!msg.stage || !msg.meta?.toolName) return false
  if (msg.content || msg.images?.length || msg.files?.length || msg.preview) {
    return false
  }
  if (msg.workflow || msg.review || msg.asks?.length || msg.suggests?.length) {
    return false
  }
  if (msg.meta.toolName === 'workflow_execute') return true
  if (msg.meta.workflowId || msg.meta.workflowName) return true
  if (msg.meta.source === 'workflow') return true
  return false
}

/** Source-marked stage parts (workflow status, not user-facing) */
function isInternalStagePart(p: Part): boolean {
  return (
    p.type === 'stage' &&
    !!(
      (p as any).meta?.source === 'workflow' ||
      (p as any).meta?.workflowId ||
      (p as any).meta?.workflowName
    )
  )
}

function mergeReviewMessage(
  current: AgentMessage,
  incoming: AgentMessage
): AgentMessage {
  return {
    ...current,
    ...incoming,
    id: current.id,
    parts:
      current.parts && incoming.parts
        ? mergeMessageParts(current.parts, incoming.parts)
        : (incoming.parts ?? current.parts),
    content: incoming.content || current.content,
    review: incoming.review ?? current.review,
    actionView: incoming.actionView ?? current.actionView,
    asks: incoming.asks ?? current.asks,
    suggests: incoming.suggests ?? current.suggests,
  }
}

function getPartMergeKey(part: Part): string {
  if (part.type === 'review') return `review:${(part as any).id ?? ''}`
  if (part.type === 'ask') return `ask:${(part as any).id ?? ''}`
  if (part.type === 'actionView') {
    return `actionView:${(part as any).data?.auditId ?? ''}`
  }
  if (part.type === 'workflow') {
    return `workflow:${(part as any).logId ?? (part as any).name ?? ''}`
  }
  if (part.type === 'tool') return `tool:${(part as any).toolCallId ?? ''}`
  if (part.type === 'dirBrowser') {
    return `dirBrowser:${(part as any).workspaceHostId ?? ''}:${(part as any).path ?? ''}`
  }
  return `${part.type}:${JSON.stringify(part)}`
}

function mergeMessageParts(current: Part[], incoming: Part[]): Part[] {
  const result = [...current]
  const indexMap = new Map(
    result.map((part, index) => [getPartMergeKey(part), index])
  )
  for (const part of incoming) {
    const key = getPartMergeKey(part)
    const index = indexMap.get(key)
    if (index == null) {
      indexMap.set(key, result.length)
      result.push(part)
      continue
    }
    result[index] = { ...result[index], ...part } as Part
  }
  return result
}

function mergeWorkflowMessage(
  current: AgentMessage,
  incoming: AgentMessage
): AgentMessage {
  return {
    ...current,
    ...incoming,
    id: current.id,
    parts: incoming.parts ?? current.parts,
    workflow: {
      ...current.workflow!,
      ...incoming.workflow!,
      name: incoming.workflow?.name || current.workflow?.name || '',
      title:
        incoming.workflow?.title ||
        current.workflow?.title ||
        incoming.workflow?.name ||
        current.workflow?.name ||
        '',
      logId: incoming.workflow?.logId || current.workflow?.logId,
      summary: incoming.workflow?.summary || current.workflow?.summary,
    },
  }
}

export function upsertAgentChatMessage(
  messages: AgentMessage[],
  incoming: AgentMessage
): AgentMessage[] {
  if (isAgentChatHiddenMessage(incoming)) return messages

  const incomingReviewId = getReviewId(incoming)
  const incomingWorkflowKey = getWorkflowKey(incoming)

  const idx = messages.findIndex((item) => {
    if (item.id === incoming.id) return true
    const toolCallId = incoming.meta?.toolCallId
    if (toolCallId && item.meta?.toolCallId === toolCallId) return true
    if (incomingReviewId > 0 && getReviewId(item) === incomingReviewId) {
      return true
    }
    if (
      incomingWorkflowKey &&
      getWorkflowKey(item) &&
      getWorkflowKey(item) === incomingWorkflowKey
    ) {
      return true
    }
    return false
  })

  if (idx < 0) return [...messages, incoming]

  const current = messages[idx]!
  const next =
    incomingReviewId > 0
      ? mergeReviewMessage(current, incoming)
      : incoming.workflow && current.workflow
        ? mergeWorkflowMessage(current, incoming)
        : {
            ...incoming,
            id: current.id,
            parts: incoming.parts ?? current.parts,
          }

  const result = [...messages]
  result[idx] = next
  return result
}

export function normalizeAgentChatMessages(
  rows: AgentMessage[]
): AgentMessage[] {
  return rows.reduce<AgentMessage[]>((result, item) => {
    return upsertAgentChatMessage(result, item)
  }, [])
}
