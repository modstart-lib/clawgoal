/** claw_agent_turn — 对话轮次 */
export function createAgentTurn(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_agent_turn (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id      INTEGER NOT NULL DEFAULT 1,
  user_id        INTEGER NOT NULL DEFAULT 1,
  agent_id       INTEGER NOT NULL DEFAULT 0,
  session_id     INTEGER NOT NULL DEFAULT 0,
  source         TEXT    NOT NULL DEFAULT 'channel',
  status         TEXT    NOT NULL DEFAULT 'running',
  user_message_id      INTEGER NOT NULL DEFAULT 0,
  assistant_message_id INTEGER NOT NULL DEFAULT 0
);

CREATE TRIGGER IF NOT EXISTS claw_agent_turn_updated_at
AFTER UPDATE ON claw_agent_turn
BEGIN
  UPDATE claw_agent_turn SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS claw_agent_turn_tenant_id_idx  ON claw_agent_turn (tenant_id);
CREATE INDEX IF NOT EXISTS claw_agent_turn_user_id_idx    ON claw_agent_turn (user_id);
CREATE INDEX IF NOT EXISTS claw_agent_turn_agent_id_idx   ON claw_agent_turn (agent_id);
CREATE INDEX IF NOT EXISTS claw_agent_turn_session_id_idx ON claw_agent_turn (session_id);
CREATE INDEX IF NOT EXISTS claw_agent_turn_created_at_idx ON claw_agent_turn (created_at);
`
}
