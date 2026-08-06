/**
 * 外部 agent 反问（asks）注册表。
 *
 * 外部 agent（opencode/codex 等）通过 ACP requestPermission 发起反问时，
 * 执行器挂起等待用户回答。本模块：
 *  - waitForExternalAgentAnswer(): 注册待回答的反问 + 通过 message:outgoing 广播 asks 卡片
 *  - answerExternalAgentAsk(): 用户回答（answerAsk）时查找并 resolve 挂起的 Promise
 */

import { eventBus } from '../event/eventBus.js'
import { clawMessage } from '../types/index.js'
import type { AgentMessageContent } from '../storage/store/types.js'

interface PendingExternalAsk {
  agentId: number
  sessionId: number
  question: string
  options: { optionId: string; label: string }[]
  resolve: (optionId: string) => void
}

const pendingAsks = new Map<string, PendingExternalAsk>()

export interface ExternalAgentAskInput {
  agentId: number
  chatId: number
  channelId?: number
  userId: number
  sessionId: number
  askId: string
  question: string
  options: { optionId: string; label: string }[]
}

/**
 * 注册一个外部 agent 反问并广播 asks 卡片，返回用户回答后选中的 optionId。
 * 广播通过 claw:message:outgoing 驱动（agentLog 持久化 + web channel 展示）。
 */
export function waitForExternalAgentAnswer(
  input: ExternalAgentAskInput
): Promise<string> {
  const msgSource = input.channelId ? 'channel' : 'web'
  const asks = [
    {
      id: input.askId,
      question: input.question,
      options: input.options.map((o, i) => ({
        label: o.label,
        value: String(i),
      })),
    },
  ]
  // 1) 广播到 web 聊天界面（外部 agent 反问无 correlationId，走专用事件通道）
  void eventBus.emit('claw:externalAgent:ask', {
    agentId: input.agentId,
    chatId: input.chatId,
    sessionId: input.sessionId,
    askId: input.askId,
    question: input.question,
    options: input.options,
    channelId: input.channelId ?? 0,
  })
  // 2) 通过 message:outgoing 驱动 agentLog 持久化 asks 卡片
  void eventBus.emit('claw:message:outgoing', {
    agentId: input.agentId,
    chatId: input.chatId,
    content: clawMessage.text(''),
    userId: input.userId,
    source: msgSource,
    channelId: input.channelId ?? 0,
    sessionId: input.sessionId,
    msgId: input.askId,
    dbContent: {
      role: 'assistant',
      text: '',
      asks,
      source: msgSource,
      timestamp: String(Date.now()),
    } as AgentMessageContent,
  })

  return new Promise<string>((resolve) => {
    pendingAsks.set(input.askId, {
      agentId: input.agentId,
      sessionId: input.sessionId,
      question: input.question,
      options: input.options,
      resolve,
    })
  })
}

/** 用户回答外部 agent 反问：按 agentId+sessionId 定位挂起的反问，用回答文本匹配选项 */
export function answerExternalAgentAsk(
  agentId: number,
  sessionId: number,
  msgId: string,
  text: string
): boolean {
  let matched: { askId: string; entry: PendingExternalAsk } | null = null
  for (const [askId, entry] of pendingAsks) {
    if (entry.agentId === agentId && entry.sessionId === sessionId) {
      matched = { askId, entry }
      break
    }
  }
  if (!matched) return false

  const trimmed = String(text ?? '').trim()
  const options = matched.entry.options
  // 优先按选项 label 匹配
  let optionId = options.find((o) => o.label === trimmed)?.optionId
  if (!optionId) {
    // web 端（asks 卡片提交，msgId=askId）：text 为选项 value（0-based 下标）
    // 渠道端（直接回复消息，msgId 为空）：text 为用户输入序号（1-based）
    const oneBased = !msgId
    const idx = parseInt(trimmed, 10) - (oneBased ? 1 : 0)
    if (Number.isInteger(idx) && idx >= 0 && options[idx]) {
      optionId = options[idx]!.optionId
    }
  }
  pendingAsks.delete(matched.askId)
  optionId = optionId ?? options[0]?.optionId ?? 'allow_once'
  matched.entry.resolve(optionId)

  // 广播更新后的 asks 卡片（已完成状态），供聊天界面刷新
  const answeredLabel =
    matched.entry.options.find((o) => o.optionId === optionId)?.label ?? trimmed
  void eventBus.emit('claw:asks:answered', {
    agentId,
    sessionId,
    msgId: matched.askId,
    content: {
      role: 'assistant',
      text: '',
      asks: [
        {
          id: matched.askId,
          question: matched.entry.question,
          options: matched.entry.options.map((o, i) => ({
            label: o.label,
            value: String(i),
          })),
          answered: answeredLabel,
        },
      ],
      source: 'web',
      timestamp: String(Date.now()),
    } as AgentMessageContent,
  })
  return true
}

/** 会话中断/删除时清理未完成的反问（防止 Promise 悬挂） */
export function clearExternalAgentAsks(
  agentId: number,
  sessionId: number
): void {
  for (const [askId, entry] of pendingAsks) {
    if (entry.agentId === agentId && entry.sessionId === sessionId) {
      pendingAsks.delete(askId)
      entry.resolve(entry.options[0]?.optionId ?? 'allow_once')
    }
  }
}
