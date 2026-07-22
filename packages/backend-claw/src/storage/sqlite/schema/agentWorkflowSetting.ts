export function createAgentWorkflowSetting(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_agent_workflow_setting (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  tenant_id      INTEGER NOT NULL,
  user_id        INTEGER NOT NULL,
  agent_id       INTEGER NOT NULL,
  workflow_name  TEXT NOT NULL,
  enable         INTEGER NOT NULL DEFAULT 1,
  preset_inputs  TEXT NOT NULL DEFAULT '{}',
  locked_inputs  TEXT NOT NULL DEFAULT '[]',
  agent_fill_inputs TEXT NOT NULL DEFAULT '[]',
  model_overrides TEXT NOT NULL DEFAULT '{}',
  UNIQUE(tenant_id, user_id, agent_id, workflow_name)
);

CREATE TRIGGER IF NOT EXISTS claw_agent_workflow_setting_updated_at
AFTER UPDATE ON claw_agent_workflow_setting
BEGIN
  UPDATE claw_agent_workflow_setting SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS claw_agent_workflow_setting_unique_idx
ON claw_agent_workflow_setting (tenant_id, user_id, agent_id, workflow_name);
CREATE INDEX IF NOT EXISTS claw_agent_workflow_setting_agent_idx ON claw_agent_workflow_setting (agent_id);
`
}
