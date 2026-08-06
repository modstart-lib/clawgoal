import { getSharedDb } from '../../../../backend/src/storage/sqlite.js'
import { SqliteAgentMessagePartStore } from '../sqlite/store/agentMessagePart.js'
import { SqliteAgentTurnStore } from '../sqlite/store/agentTurn.js'
import type {
  AgentTurnRow,
  AgentTurnView,
  InsertAgentTurnInput,
  UpdateAgentTurnInput,
} from './agentTurn.js'
import type {
  AgentMessagePartRow,
  UpsertAgentMessagePartInput,
} from './agentMessagePart.js'

let turnStore: SqliteAgentTurnStore | null = null
let partStore: SqliteAgentMessagePartStore | null = null

function stores() {
  const db = getSharedDb()
  turnStore ??= new SqliteAgentTurnStore(db)
  partStore ??= new SqliteAgentMessagePartStore(db)
  return { turn: turnStore, part: partStore }
}

export function insertAgentTurn(input: InsertAgentTurnInput): AgentTurnRow {
  return stores().turn.insertAgentTurn(input)
}

export function updateAgentTurn(id: number, input: UpdateAgentTurnInput): void {
  stores().turn.updateAgentTurn(id, input)
}

export function upsertAgentMessagePart(
  input: UpsertAgentMessagePartInput
): AgentMessagePartRow {
  return stores().part.upsertAgentMessagePart(input)
}

export function listAgentTurnsBefore(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  limit: number
  beforeTurnId?: number
}): { rows: AgentTurnView[]; hasMore: boolean } {
  const { turn, part } = stores()
  const { rows, hasMore } = turn.listAgentTurnsBefore(input)
  const partRows = part.listAgentMessagePartsByTurnIds(
    rows.map((row) => row.id)
  )
  const partsByMessageId = new Map<number, any[]>()
  for (const partRow of partRows) {
    const list = partsByMessageId.get(partRow.message_id) ?? []
    list.push(part.parsePart(partRow))
    partsByMessageId.set(partRow.message_id, list)
  }
  return {
    hasMore,
    rows: rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      status: row.status,
      source: row.source,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      userMessage:
        row.user_message_id > 0
          ? {
              id: row.user_message_id,
              role: 'user',
              status: 'done',
              parts: partsByMessageId.get(row.user_message_id) ?? [],
            }
          : null,
      assistantMessage:
        row.assistant_message_id > 0
          ? {
              id: row.assistant_message_id,
              role: 'assistant',
              status: row.status === 'running' ? 'streaming' : 'done',
              parts: partsByMessageId.get(row.assistant_message_id) ?? [],
            }
          : null,
    })),
  }
}
