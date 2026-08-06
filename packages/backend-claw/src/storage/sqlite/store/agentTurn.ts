import type { Database, Statement } from 'bun:sqlite'
import { makeSqlHelper } from '../../../../../backend/src/storage/sqlite.js'
import type {
  AgentTurnRow,
  InsertAgentTurnInput,
  UpdateAgentTurnInput,
} from '../../store/agentTurn.js'

export class SqliteAgentTurnStore {
  private sql: (query: string) => Statement
  constructor(db: Database) {
    this.sql = makeSqlHelper(db, (q) => q)
  }

  insertAgentTurn(input: InsertAgentTurnInput): AgentTurnRow {
    const info = this.sql(
      `
      INSERT INTO claw_agent_turn (tenant_id, user_id, agent_id, session_id, source, status)
      VALUES ($tenantId, $userId, $agentId, $sessionId, $source, $status)
    `
    ).run({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      source: input.source,
      status: input.status ?? 'running',
    })
    return this.findAgentTurnById(Number(info.lastInsertRowid))!
  }

  updateAgentTurn(id: number, input: UpdateAgentTurnInput): void {
    const row = this.findAgentTurnById(id)
    if (!row) return
    this.sql(
      `
      UPDATE claw_agent_turn
      SET status = $status,
          user_message_id = $userMessageId,
          assistant_message_id = $assistantMessageId,
          updated_at = datetime('now', 'localtime')
      WHERE id = $id
    `
    ).run({
      id,
      status: input.status ?? row.status,
      userMessageId: input.userMessageId ?? row.user_message_id,
      assistantMessageId: input.assistantMessageId ?? row.assistant_message_id,
    })
  }

  findAgentTurnById(id: number): AgentTurnRow | undefined {
    return (
      (this.sql('SELECT * FROM claw_agent_turn WHERE id = ?').get(id) as
        | AgentTurnRow
        | undefined) ?? undefined
    )
  }

  listAgentTurnsBefore(input: {
    tenantId: number
    userId: number
    agentId: number
    sessionId: number
    limit: number
    beforeTurnId?: number
  }): { rows: AgentTurnRow[]; hasMore: boolean } {
    const fetchLimit = input.limit + 1
    let rows: AgentTurnRow[]
    if (input.beforeTurnId && input.beforeTurnId > 0) {
      rows = this.sql(
        `
        SELECT * FROM claw_agent_turn
        WHERE tenant_id = ? AND user_id = ? AND agent_id = ? AND session_id = ? AND id < ?
        ORDER BY id DESC LIMIT ?
      `
      ).all(
        input.tenantId,
        input.userId,
        input.agentId,
        input.sessionId,
        input.beforeTurnId,
        fetchLimit
      ) as AgentTurnRow[]
    } else {
      rows = this.sql(
        `
        SELECT * FROM claw_agent_turn
        WHERE tenant_id = ? AND user_id = ? AND agent_id = ? AND session_id = ?
        ORDER BY id DESC LIMIT ?
      `
      ).all(
        input.tenantId,
        input.userId,
        input.agentId,
        input.sessionId,
        fetchLimit
      ) as AgentTurnRow[]
    }
    const hasMore = rows.length > input.limit
    return {
      rows: (hasMore ? rows.slice(0, input.limit) : rows).reverse(),
      hasMore,
    }
  }
}
