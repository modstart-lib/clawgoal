import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import type { ToolEndEvent } from '../../event/eventBus.js'
import type { AgentMessageContent, AgentMessagePart } from './types.js'

export function nowMessageTs(): string {
  return String(Date.now())
}

export function parseWorkflowExecuteResult(result?: string): {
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
    'agentMessage.workflowExecuteResult'
  ) as Record<string, any> | null
  if (!payload) return null
  const output =
    typeof payload.output === 'string'
      ? safeJsonParse(
          payload.output,
          {} as Record<string, any>,
          'agentMessage.workflowExecuteOutput'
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

export function getWorkflowNameFromMeta(meta?: Record<string, any>): string {
  const detail = safeJsonParse(
    String(meta?.detail ?? '{}'),
    {} as Record<string, any>,
    'agentMessage.workflowExecuteMeta'
  )
  return String(detail.workflow_name ?? detail.workflowName ?? 'workflow')
}

export function buildWorkflowExecuteContent(input: {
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
    timestamp: nowMessageTs(),
  }
}

export function buildToolEndContent(
  evt: ToolEndEvent,
  toolTitle: string,
  toolName: string,
  workflowResult: ReturnType<typeof parseWorkflowExecuteResult> | null,
  parsedMeta: Record<string, any> | undefined,
  source: AgentMessageContent['source']
): AgentMessageContent {
  if (evt.toolName === 'workflow_execute') {
    return buildWorkflowExecuteContent({
      name: workflowResult?.workflowName || getWorkflowNameFromMeta(parsedMeta),
      title:
        workflowResult?.workflowTitle ||
        workflowResult?.workflowName ||
        getWorkflowNameFromMeta(parsedMeta),
      status: evt.success ? workflowResult?.status || 'success' : 'failed',
      logId: workflowResult?.logId,
      summary: evt.success
        ? workflowResult?.summary
        : workflowResult?.summary || evt.result || undefined,
      meta: parsedMeta,
      source,
    })
  }

  return {
    role: 'assistant',
    stage: {
      title: toolTitle || toolName,
      status: evt.success ? 'success' : 'error',
      success: evt.success ? (evt.result ?? undefined) : undefined,
      error: evt.success ? undefined : (evt.result ?? undefined),
    },
    meta: parsedMeta,
    source,
    timestamp: nowMessageTs(),
  }
}

export function contentToParts(
  content: AgentMessageContent
): AgentMessagePart[] {
  const parts: AgentMessagePart[] = []
  if (content.text) parts.push({ type: 'text', text: content.text })
  for (const url of content.images ?? []) {
    parts.push({ type: 'image', url, name: String(url).split('/').pop() ?? '' })
  }
  for (const url of content.files ?? []) {
    parts.push({ type: 'file', url, name: String(url).split('/').pop() ?? '' })
  }
  if (content.workflow) parts.push({ type: 'workflow', ...content.workflow })
  if (content.review) {
    parts.push({
      type: 'review',
      id: content.review.id,
      reviewType: content.review.type,
      title: content.review.title,
      summary: content.review.summary,
      status: content.review.status,
    })
  }
  if (content.stage) {
    const toolName = content.meta?.toolName
    parts.push({
      type: toolName ? 'tool' : 'stage',
      title: content.stage.title,
      status: content.stage.status,
      success: content.stage.success,
      error: content.stage.error,
      toolName,
      label: content.meta?.label,
      toolCallId: content.meta?.toolCallId,
      paramsPreview: content.stage.success || content.stage.error,
    })
  }
  if (content.actionView) {
    parts.push({
      type: 'actionView',
      label: content.actionView.label,
      data: content.actionView.data,
    })
  }
  for (const ask of content.asks ?? []) {
    parts.push({
      type: 'ask',
      id: ask.id,
      question: ask.question,
      options: ask.options ?? [],
      optionActive: ask.answered ? 0 : -1,
      optionSelected: ask.answered,
    })
  }
  for (const suggest of content.suggests ?? []) {
    parts.push({ type: 'suggest', text: suggest.text, icon: suggest.icon })
  }
  return content.parts?.length ? content.parts : parts
}
