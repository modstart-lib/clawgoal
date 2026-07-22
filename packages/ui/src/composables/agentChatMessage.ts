import type { AgentMessage } from '../components/AgentChat/types.ts'

function getReviewId(msg: AgentMessage): number {
  const reviewId = Number(msg.review?.id ?? 0)
  if (reviewId > 0) return reviewId
  const actionViewAuditId = Number((msg as any).actionView?.data?.auditId ?? 0)
  return actionViewAuditId > 0 ? actionViewAuditId : 0
}

function getWorkflowKey(msg: AgentMessage): string {
  const logId = Number(msg.workflow?.logId ?? 0)
  if (logId > 0) return `log:${logId}`
  const toolCallId = msg.meta?.toolCallId
  if (toolCallId && msg.workflow) return `tool:${toolCallId}`
  if (msg.workflow?.name) return `name:${msg.workflow.name}`
  return ''
}

export function isAgentChatHiddenMessage(msg: AgentMessage): boolean {
  if (!msg.stage || !msg.meta?.toolName) return false
  // 有实质内容的消息不隐藏
  if (msg.content || msg.images?.length || msg.files?.length || msg.preview) {
    return false
  }
  if (msg.workflow || msg.review || msg.asks?.length || msg.suggests?.length) {
    return false
  }
  // workflow_execute 自身的工作流卡片由 workflow 字段展示，不应同时显示 stage 卡片
  if (msg.meta.toolName === 'workflow_execute') return true
  // 关联到工作流的工具元数据指示这是一条不应独立展示的内部状态消息
  if (msg.meta.workflowId || msg.meta.workflowName) return true
  // 工作流引擎内部调用的工具进度（如 workspaceHost 步骤）由 workflow 卡片承载，不独立显示
  if (msg.meta.source === 'workflow' || msg.meta.internal) return true
  return false
}

function mergeReviewMessage(
  current: AgentMessage,
  incoming: AgentMessage
): AgentMessage {
  return {
    ...current,
    ...incoming,
    id: current.id,
    content: incoming.content || current.content,
    review: incoming.review ?? current.review,
    actionView: incoming.actionView ?? current.actionView,
    asks: incoming.asks ?? current.asks,
    suggests: incoming.suggests ?? current.suggests,
  }
}

function mergeWorkflowMessage(
  current: AgentMessage,
  incoming: AgentMessage
): AgentMessage {
  return {
    ...current,
    ...incoming,
    id: current.id,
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
        : { ...incoming, id: current.id }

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
