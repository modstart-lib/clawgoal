import type { AgentMessagePart } from './agentMessage.js'

export type AgentTurnStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'paused'
  | 'cancelled'

export interface AgentTurnRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  agent_id: number
  session_id: number
  source: string
  status: AgentTurnStatus
  user_message_id: number
  assistant_message_id: number
}

export interface InsertAgentTurnInput {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  source: string
  status?: AgentTurnStatus
}

export interface UpdateAgentTurnInput {
  status?: AgentTurnStatus
  userMessageId?: number
  assistantMessageId?: number
}

export interface AgentTurnMessageView {
  id: number
  role: 'user' | 'assistant'
  parts: AgentMessagePart[]
  status: string
}

export interface AgentTurnView {
  id: number
  sessionId: number
  status: AgentTurnStatus
  source: string
  createdAt: string
  updatedAt: string
  userMessage: AgentTurnMessageView | null
  assistantMessage: AgentTurnMessageView | null
}
