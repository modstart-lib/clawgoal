export function createWorkflowLog(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_workflow_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id   INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  workflow_id INTEGER NOT NULL DEFAULT 0,
  workflow_name TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL DEFAULT '',
  seq_id      INTEGER NOT NULL DEFAULT 1,
  data        TEXT NOT NULL DEFAULT '{}',
  logs        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'idle',
  status_msg  TEXT NOT NULL DEFAULT '',
  start_time  INTEGER,
  end_time    INTEGER,
  session_id  INTEGER NOT NULL DEFAULT 0,
  task_id     INTEGER NOT NULL DEFAULT 0,
  agent_id    INTEGER NOT NULL DEFAULT 0
);

CREATE TRIGGER IF NOT EXISTS claw_workflow_log_updated_at
AFTER UPDATE ON claw_workflow_log
BEGIN
  UPDATE claw_workflow_log SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS claw_workflow_log_tenant_id_idx ON claw_workflow_log (tenant_id);
CREATE INDEX IF NOT EXISTS claw_workflow_log_workflow_id_idx ON claw_workflow_log (workflow_id);
CREATE INDEX IF NOT EXISTS claw_workflow_log_workflow_name_idx ON claw_workflow_log (workflow_name);
`
}
