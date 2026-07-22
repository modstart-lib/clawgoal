import type { Database } from 'bun:sqlite'

export interface SessionChannelBindingRow {
  id: number
  created_at: string
  updated_at: string
  tenant_id: number
  user_id: number
  session_id: number
  agent_id: number
  channel_id: number
  chat_id: string
  thread_key: string
  active: number
}

export class SessionChannelBindingStore {
  constructor(private readonly db: Database) {}

  bind(input: {
    tenantId: number
    userId: number
    sessionId: number
    agentId: number
    channelId: number
    chatId: string
    threadKey?: string
  }): void {
    const existing = this.db
      .prepare(
        `SELECT id FROM claw_session_channel_binding
        WHERE tenant_id = ? AND user_id = ? AND session_id = ? AND agent_id = ?
          AND channel_id = ? AND chat_id = ? AND thread_key = ?
        ORDER BY id DESC LIMIT 1`
      )
      .get(
        input.tenantId,
        input.userId,
        input.sessionId,
        input.agentId,
        input.channelId,
        input.chatId,
        input.threadKey ?? ''
      ) as { id: number } | undefined

    if (existing) {
      this.db
        .prepare(
          `UPDATE claw_session_channel_binding
          SET active = 1, updated_at = datetime('now', 'localtime')
          WHERE id = ?`
        )
        .run(existing.id)
      return
    }

    this.db
      .prepare(
        `INSERT INTO claw_session_channel_binding
        (tenant_id, user_id, session_id, agent_id, channel_id, chat_id, thread_key, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        input.tenantId,
        input.userId,
        input.sessionId,
        input.agentId,
        input.channelId,
        input.chatId,
        input.threadKey ?? ''
      )
  }

  upsert(input: {
    tenantId: number
    userId: number
    sessionId: number
    agentId: number
    channelId: number
    chatId: string
    threadKey?: string
  }): void {
    this.bind(input)
  }

  findActive(input: {
    tenantId?: number
    userId?: number
    agentId?: number
    channelId: number
    chatId: string
    threadKey?: string
  }): SessionChannelBindingRow[] {
    const conds = [
      'channel_id = ?',
      'chat_id = ?',
      'thread_key = ?',
      'active = 1',
    ]
    const params: Array<string | number> = [
      input.channelId,
      input.chatId,
      input.threadKey ?? '',
    ]
    if (input.tenantId != null) {
      conds.push('tenant_id = ?')
      params.push(input.tenantId)
    }
    if (input.userId != null) {
      conds.push('user_id = ?')
      params.push(input.userId)
    }
    if (input.agentId != null) {
      conds.push('agent_id = ?')
      params.push(input.agentId)
    }
    return this.db
      .prepare(
        `SELECT * FROM claw_session_channel_binding
        WHERE ${conds.join(' AND ')}
        ORDER BY id DESC LIMIT 10`
      )
      .all(...params) as SessionChannelBindingRow[]
  }

  deactivateSession(sessionId: number): void {
    this.db
      .prepare(
        `UPDATE claw_session_channel_binding
        SET active = 0, updated_at = datetime('now', 'localtime')
        WHERE session_id = ?`
      )
      .run(sessionId)
  }
}
