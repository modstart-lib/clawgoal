export function createSessionChannelBinding(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_session_channel_binding (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id   INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  session_id  INTEGER NOT NULL,
  agent_id    INTEGER NOT NULL,
  channel_id  INTEGER NOT NULL,
  chat_id     TEXT NOT NULL,
  thread_key  TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TRIGGER IF NOT EXISTS claw_session_channel_binding_updated_at
AFTER UPDATE ON claw_session_channel_binding
BEGIN
  UPDATE claw_session_channel_binding SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS claw_session_channel_binding_session_idx ON claw_session_channel_binding (session_id);
CREATE INDEX IF NOT EXISTS claw_session_channel_binding_route_idx ON claw_session_channel_binding (channel_id, chat_id, thread_key, active);
`
}
