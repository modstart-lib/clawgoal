/**
 * agentChatTurn — Partition messages into Turns (OpenChamber-style turn model).
 *
 * A Turn starts with a user message and includes all subsequent assistant
 * messages until the next user message (or end of list).
 *
 * This is a pure computation: no reactivity, no side effects.
 */

import type { AgentMessage } from '../components/AgentChat/types'

/**
 * Turn record — groups a user message with its assistant responses.
 */
export interface TurnRecord {
  /** Turn ID = user message ID (or synthetic ID for assistant-only head) */
  turnId: string
  /** The user message that started this turn (null if assistant-only head) */
  userMessage: AgentMessage | null
  /** Assistant messages in this turn */
  assistantMessages: AgentMessage[]
  /** Whether this turn contains any tool/stage parts */
  hasTools: boolean
  /** Whether this turn is still being generated (last assistant msg is streaming) */
  isStreaming: boolean
}

/**
 * Partition a flat message list into TurnRecords.
 *
 * @param messages  Flat message list (sorted oldest → newest)
 * @returns         Array of TurnRecords (oldest turn first)
 */
export function partitionTurns(messages: AgentMessage[]): TurnRecord[] {
  const turns: TurnRecord[] = []

  for (const msg of messages) {
    if (msg.type === 'newSession') continue

    if (msg.role === 'user') {
      // 旧数据兼容：asksResponse 类型的 user 消息不切 turn，直接忽略
      if (msg.meta?.type === 'asksResponse') continue

      // Start a new turn
      turns.push({
        turnId: msg.id,
        userMessage: msg,
        assistantMessages: [],
        hasTools: false,
        isStreaming: false,
      })
    } else if (msg.role === 'assistant') {
      // Attach to the most recent turn, or create a synthetic turn if none exists
      if (turns.length === 0) {
        turns.push({
          turnId: `turn-assistant-${msg.id}`,
          userMessage: null,
          assistantMessages: [],
          hasTools: false,
          isStreaming: false,
        })
      }
      const lastTurn = turns[turns.length - 1]!
      lastTurn.assistantMessages.push(msg)

      // Detect tool/stage content — check both parts and legacy fields
      if (msg.parts) {
        lastTurn.hasTools =
          lastTurn.hasTools ||
          msg.parts.some(
            (p) =>
              p.type === 'tool' || p.type === 'stage' || p.type === 'workflow'
          )
      } else {
        lastTurn.hasTools =
          lastTurn.hasTools ||
          !!msg.stage ||
          !!msg.workflow ||
          !!msg.meta?.toolCallId
      }

      // Streaming detection: no timestamp content = still in progress
      if (!msg.timestamp || msg.timestamp === '') {
        lastTurn.isStreaming = true
      }
    }
  }

  return turns
}

/**
 * Flatten turns back to a message list (for backward compat).
 */
export function flattenTurns(turns: TurnRecord[]): AgentMessage[] {
  const msgs: AgentMessage[] = []
  for (const turn of turns) {
    if (turn.userMessage) msgs.push(turn.userMessage)
    for (const am of turn.assistantMessages) msgs.push(am)
  }
  return msgs
}
