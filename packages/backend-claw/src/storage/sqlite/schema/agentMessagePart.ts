/** claw_agent_message_part — 对话消息 Part */
export function createAgentMessagePart(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_agent_message_part (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id   INTEGER NOT NULL DEFAULT 1,
  user_id     INTEGER NOT NULL DEFAULT 1,
  agent_id    INTEGER NOT NULL DEFAULT 0,
  session_id  INTEGER NOT NULL DEFAULT 0,
  turn_id     INTEGER NOT NULL DEFAULT 0,
  message_id  INTEGER NOT NULL DEFAULT 0,
  part_id     TEXT    NOT NULL,
  seq         INTEGER NOT NULL DEFAULT 0,
  type        TEXT    NOT NULL,
  status      TEXT,
  content     TEXT    NOT NULL DEFAULT '{}'
);

CREATE TRIGGER IF NOT EXISTS claw_agent_message_part_updated_at
AFTER UPDATE ON claw_agent_message_part
BEGIN
  UPDATE claw_agent_message_part SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS claw_agent_message_part_unique_idx ON claw_agent_message_part (turn_id, message_id, part_id);
CREATE INDEX IF NOT EXISTS claw_agent_message_part_tenant_id_idx  ON claw_agent_message_part (tenant_id);
CREATE INDEX IF NOT EXISTS claw_agent_message_part_user_id_idx    ON claw_agent_message_part (user_id);
CREATE INDEX IF NOT EXISTS claw_agent_message_part_agent_id_idx   ON claw_agent_message_part (agent_id);
CREATE INDEX IF NOT EXISTS claw_agent_message_part_session_id_idx ON claw_agent_message_part (session_id);
CREATE INDEX IF NOT EXISTS claw_agent_message_part_turn_id_idx    ON claw_agent_message_part (turn_id);
`
}
