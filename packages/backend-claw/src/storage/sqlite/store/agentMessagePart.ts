import type { Database, Statement } from 'bun:sqlite'
import { makeSqlHelper } from '../../../../../backend/src/storage/sqlite.js'
import { safeJsonParse } from '../../../../../backend/src/utils/json.js'
import type {
  AgentMessagePartRow,
  UpsertAgentMessagePartInput,
} from '../../store/agentMessagePart.js'
import type { AgentMessagePart } from '../../store/agentMessage.js'

export class SqliteAgentMessagePartStore {
  private sql: (query: string) => Statement
  constructor(db: Database) {
    this.sql = makeSqlHelper(db, (q) => q)
  }

  upsertAgentMessagePart(
    input: UpsertAgentMessagePartInput
  ): AgentMessagePartRow {
    this.sql(
      `
      INSERT INTO claw_agent_message_part
        (tenant_id, user_id, agent_id, session_id, turn_id, message_id, part_id, seq, type, status, content)
      VALUES
        ($tenantId, $userId, $agentId, $sessionId, $turnId, $messageId, $partId, $seq, $type, $status, $content)
      ON CONFLICT(turn_id, message_id, part_id) DO UPDATE SET
        seq = excluded.seq,
        type = excluded.type,
        status = excluded.status,
        content = excluded.content,
        updated_at = datetime('now', 'localtime')
    `
    ).run({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      turnId: input.turnId,
      messageId: input.messageId,
      partId: input.partId,
      seq: input.seq,
      type: input.type,
      status: input.status ?? null,
      content: JSON.stringify(input.content),
    })
    return this.sql(
      'SELECT * FROM claw_agent_message_part WHERE turn_id = ? AND message_id = ? AND part_id = ?'
    ).get(input.turnId, input.messageId, input.partId) as AgentMessagePartRow
  }

  listAgentMessagePartsByTurnIds(turnIds: number[]): AgentMessagePartRow[] {
    if (turnIds.length === 0) return []
    const placeholders = turnIds.map(() => '?').join(',')
    return this.sql(
      `SELECT * FROM claw_agent_message_part WHERE turn_id IN (${placeholders}) ORDER BY turn_id ASC, message_id ASC, seq ASC, id ASC`
    ).all(...turnIds) as AgentMessagePartRow[]
  }

  parsePart(row: AgentMessagePartRow): AgentMessagePart {
    const parsed = safeJsonParse(
      row.content,
      null,
      'agentMessagePart.content'
    ) as AgentMessagePart | null
    return parsed ?? { type: row.type, id: row.part_id }
  }
}
