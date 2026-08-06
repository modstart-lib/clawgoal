/** claw_tool_call_log — 工具调用日志，记录所有 tools 的执行记录 */
export function createToolCallLog(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_tool_call_log (
  id            INTEGER  PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id     INTEGER  NOT NULL DEFAULT 0,
  user_id       INTEGER  NOT NULL DEFAULT 0,
  agent_id      INTEGER  NOT NULL DEFAULT 0,
  session_id    INTEGER  NOT NULL DEFAULT 0,
  task_id       INTEGER  DEFAULT 0,
  tool_name     TEXT     NOT NULL DEFAULT '',
  tool_call_id  TEXT     NOT NULL DEFAULT '',
  args          TEXT     NOT NULL DEFAULT '{}',
  result        TEXT     DEFAULT '',
  success       INTEGER  NOT NULL DEFAULT 0,
  source        TEXT     NOT NULL DEFAULT '',
  meta_json     TEXT     DEFAULT '{}',
  started_at    TEXT     NOT NULL DEFAULT '',
  finished_at   TEXT     DEFAULT '',
  duration_ms   INTEGER  NOT NULL DEFAULT 0
);

CREATE TRIGGER IF NOT EXISTS claw_tool_call_log_updated_at
AFTER UPDATE ON claw_tool_call_log
BEGIN
  UPDATE claw_tool_call_log SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS claw_tool_call_log_tenant_id_idx ON claw_tool_call_log (tenant_id);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_user_id_idx ON claw_tool_call_log (user_id);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_agent_id_idx ON claw_tool_call_log (agent_id);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_session_id_idx ON claw_tool_call_log (session_id);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_tool_name_idx ON claw_tool_call_log (tool_name);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_source_idx ON claw_tool_call_log (source);
CREATE INDEX IF NOT EXISTS claw_tool_call_log_created_at_idx ON claw_tool_call_log (created_at DESC);
`
}
