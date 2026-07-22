import type { AgentMessageContent } from '../storage/store/types.js'

export interface ChannelCapabilities {
  channel: 'web' | 'im'
  richCard: boolean
  markdown: boolean
  buttons: boolean
  filePreview: boolean
  deepLink: boolean
  maxTextLength: number
}

export interface RenderedMessage {
  sessionMessageId: number
  text: string
  markdown?: string
  buttons?: Array<{ label: string; action?: string; url?: string }>
  webUrl?: string
  shouldSend: boolean
  truncateReason?: 'tooLong' | 'unsupported' | 'sensitive'
}

export const WEB_CHANNEL_CAPABILITIES: ChannelCapabilities = {
  channel: 'web',
  richCard: true,
  markdown: true,
  buttons: true,
  filePreview: true,
  deepLink: true,
  maxTextLength: 20000,
}

export const IM_CHANNEL_CAPABILITIES: ChannelCapabilities = {
  channel: 'im',
  richCard: false,
  markdown: true,
  buttons: false,
  filePreview: false,
  deepLink: true,
  maxTextLength: 3500,
}

function summarizeMessage(message: AgentMessageContent): string {
  if (message.text?.trim()) return message.text.trim()
  if (message.workflow) {
    const parts = [
      `工作流：${message.workflow.title || message.workflow.name}`,
      `状态：${message.workflow.status}`,
    ]
    if (message.workflow.summary) parts.push(message.workflow.summary)
    if (message.workflow.logId) parts.push(`日志：#${message.workflow.logId}`)
    return parts.join('\n')
  }
  if (message.review) {
    return [
      `审核：${message.review.title}`,
      `状态：${message.review.status}`,
      message.review.summary,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (message.stage) {
    return `${message.stage.title}: ${message.stage.status}`
  }
  if (message.asks?.length) {
    return message.asks.map((ask) => ask.question).join('\n')
  }
  if (message.actionView?.label) return message.actionView.label
  return ''
}

export function renderSessionMessage(input: {
  sessionMessageId?: number
  message: AgentMessageContent
  capabilities: ChannelCapabilities
  webBaseUrl?: string
}): RenderedMessage {
  const text = summarizeMessage(input.message)
  const maxLen = input.capabilities.maxTextLength
  const truncated = text.length > maxLen
  const finalText = truncated ? `${text.slice(0, maxLen - 3)}...` : text
  const workflowLogId = input.message.workflow?.logId
  const reviewId = input.message.review?.id
  const webUrl =
    input.capabilities.deepLink && input.webBaseUrl
      ? workflowLogId
        ? `${input.webBaseUrl.replace(/\/$/, '')}/claw/workflow?logId=${workflowLogId}`
        : reviewId
          ? `${input.webBaseUrl.replace(/\/$/, '')}/claw/agentAudit/${reviewId}`
          : undefined
      : undefined
  const buttons =
    input.capabilities.buttons && webUrl
      ? [{ label: '打开详情', url: webUrl }]
      : undefined
  return {
    sessionMessageId: input.sessionMessageId ?? 0,
    text: finalText,
    markdown: input.capabilities.markdown ? finalText : undefined,
    buttons,
    webUrl,
    shouldSend: finalText.length > 0,
    truncateReason: truncated ? 'tooLong' : undefined,
  }
}
