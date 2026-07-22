export function createWorkflow(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_workflow (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id     INTEGER NOT NULL,
  user_id       INTEGER NOT NULL,
  name          TEXT NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  source        TEXT NOT NULL DEFAULT 'user',
  kind          TEXT NOT NULL DEFAULT 'userWorkflow',
  role_name     TEXT,
  workflow_key  TEXT,
  readonly      INTEGER NOT NULL DEFAULT 0,
  callable      INTEGER NOT NULL DEFAULT 1,
  continuation_only INTEGER NOT NULL DEFAULT 0,
  input_schema  TEXT NOT NULL DEFAULT '[]',
  output_schema TEXT NOT NULL DEFAULT '[]',
  agent_ids     TEXT NOT NULL DEFAULT '[]',
  enable        INTEGER NOT NULL DEFAULT 1,
  models        TEXT NOT NULL DEFAULT '{}',
  data          TEXT NOT NULL DEFAULT '{}',
  hook_enable   INTEGER NOT NULL DEFAULT 0,
  hook_token    TEXT
);

CREATE TRIGGER IF NOT EXISTS claw_workflow_updated_at
AFTER UPDATE ON claw_workflow
BEGIN
  UPDATE claw_workflow SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS claw_workflow_name_user_idx ON claw_workflow (tenant_id, user_id, name);
CREATE INDEX IF NOT EXISTS claw_workflow_tenant_id_idx ON claw_workflow (tenant_id);
CREATE INDEX IF NOT EXISTS claw_workflow_user_id_idx ON claw_workflow (user_id);
`
}
