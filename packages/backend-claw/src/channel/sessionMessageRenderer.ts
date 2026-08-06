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

function formatStatus(status: string): string {
  const map: Record<string, string> = {
    running: '运行中',
    paused: '待反馈',
    success: '成功',
    failed: '失败',
    cancelled: '已取消',
    pending: '待审核',
    approved: '已通过',
    rejected: '需修改',
    error: '失败',
  }
  return map[status] ?? status
}

function formatAsks(asks: NonNullable<AgentMessageContent['asks']>): string {
  const lines: string[] = []
  asks.forEach((ask, askIndex) => {
    const prefix = asks.length > 1 ? `${askIndex + 1}. ` : ''
    lines.push(`${prefix}${ask.question}`)
    const options = ask.options ?? []
    options.forEach((option, optionIndex) => {
      lines.push(
        `${optionIndex + 1}. ${
          typeof option === 'string' ? option : option.label
        }`
      )
    })
    if (ask.answered) lines.push(`已回答：${ask.answered}`)
  })
  if (asks.some((ask) => !ask.answered)) {
    lines.push('请直接回复序号或选项文字；需要补充说明时也可以直接回复文本。')
  }
  return lines.join('\n')
}

function summarizePart(part: Record<string, any>): string {
  if (part.type === 'text') return String(part.text ?? '').trim()
  if (part.type === 'ask') {
    return formatAsks([
      {
        id: String(part.id ?? ''),
        question: String(part.question ?? ''),
        options: part.options ?? [],
        answered: part.optionSelected ?? part.answered,
      },
    ])
  }
  if (part.type === 'tool') {
    const label = part.label || part.toolName || part.title
    const status = formatStatus(String(part.status ?? ''))
    const preview = part.paramsPreview || part.success || part.error
    return [`工具：${label}`, `状态：${status}`, preview]
      .filter(Boolean)
      .join('\n')
  }
  if (part.type === 'workflow') {
    const title = part.title || part.name
    return [
      `工作流：${title}`,
      `状态：${formatStatus(String(part.status ?? ''))}`,
      part.summary,
      part.logId ? `日志：#${part.logId}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (part.type === 'review') {
    return [
      `审核：${part.title}`,
      `状态：${formatStatus(String(part.status ?? ''))}`,
      part.summary,
      part.status === 'pending'
        ? '请回复：审核合并 / 继续修改 <建议> / 取消合并。'
        : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (part.type === 'stage') {
    return [
      `${part.title}: ${formatStatus(String(part.status ?? ''))}`,
      part.success || part.error,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (part.type === 'actionView') return String(part.label ?? '')
  if (part.type === 'suggest') return String(part.text ?? '')
  if (part.type === 'dirBrowser') {
    return [
      `工作目录：${part.title || part.path || ''}`,
      part.path ? `路径：${part.path}` : '',
      part.url ? `链接：${part.url}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

function summarizeMessage(message: AgentMessageContent): string {
  if (message.parts?.length) {
    return message.parts.map(summarizePart).filter(Boolean).join('\n\n')
  }

  const blocks: string[] = []
  if (message.text?.trim()) blocks.push(message.text.trim())
  if (message.workflow) {
    blocks.push(
      [
        `工作流：${message.workflow.title || message.workflow.name}`,
        `状态：${formatStatus(message.workflow.status)}`,
        message.workflow.summary,
        message.workflow.logId ? `日志：#${message.workflow.logId}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
  if (message.review) {
    blocks.push(
      [
        `审核：${message.review.title}`,
        `状态：${formatStatus(message.review.status)}`,
        message.review.summary,
        message.review.status === 'pending'
          ? '请回复：审核合并 / 继续修改 <建议> / 取消合并。'
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
  if (message.stage) {
    blocks.push(
      [
        `${message.stage.title}: ${formatStatus(message.stage.status)}`,
        message.stage.success || message.stage.error,
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
  if (message.asks?.length) {
    blocks.push(formatAsks(message.asks))
  }
  if (message.actionView?.label) blocks.push(message.actionView.label)
  return blocks.filter(Boolean).join('\n\n')
}

function findDirBrowser(
  input: AgentMessageContent
): Record<string, any> | null {
  for (const part of input.parts ?? []) {
    if (part.type === 'dirBrowser') return part
  }
  return null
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
  const dirBrowser = findDirBrowser(input.message)
  const webUrl =
    input.capabilities.deepLink && input.webBaseUrl
      ? workflowLogId
        ? `${input.webBaseUrl.replace(/\/$/, '')}/claw/workflow?logId=${workflowLogId}`
        : reviewId
          ? `${input.webBaseUrl.replace(/\/$/, '')}/claw/agentAudit/${reviewId}`
          : dirBrowser
            ? `${input.webBaseUrl.replace(/\/$/, '')}${
                dirBrowser.url ||
                `/claw/dirBrowser?workspaceHostId=${Number(dirBrowser.workspaceHostId ?? -1)}&path=${encodeURIComponent(String(dirBrowser.path ?? ''))}`
              }`
            : undefined
      : undefined
  const buttons =
    input.capabilities.buttons && webUrl
      ? [{ label: '打开详情', url: webUrl }]
      : undefined
  const textWithUrl =
    webUrl && !buttons
      ? [finalText, webUrl].filter(Boolean).join('\n\n')
      : finalText
  return {
    sessionMessageId: input.sessionMessageId ?? 0,
    text: textWithUrl,
    markdown: input.capabilities.markdown ? textWithUrl : undefined,
    buttons,
    webUrl,
    shouldSend: textWithUrl.length > 0,
    truncateReason: truncated ? 'tooLong' : undefined,
  }
}
