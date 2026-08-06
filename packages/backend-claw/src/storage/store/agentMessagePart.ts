import type { AgentMessagePart } from './agentMessage.js'

export interface AgentMessagePartRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  agent_id: number
  session_id: number
  turn_id: number
  message_id: number
  part_id: string
  seq: number
  type: string
  status: string | null
  content: string
}

export interface UpsertAgentMessagePartInput {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  turnId: number
  messageId: number
  partId: string
  seq: number
  type: string
  status?: string
  content: AgentMessagePart
}
