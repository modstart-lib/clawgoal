/** claw_workspace_host_execute_log — AI 执行器运行日志 */
export function createWorkspaceHostExecuteLog(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_workspace_host_execute_log (
  id            INTEGER  PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  -- 所属用户 ID（SaaS 多租户隔离）
  tenant_id       INTEGER  NOT NULL DEFAULT 1,
  user_id       INTEGER  NOT NULL DEFAULT 1,
  -- 关联的工作主机
  workspace_host_id   INTEGER  NOT NULL DEFAULT -1,
  workspace_host_name TEXT,
  workspace_host_title TEXT,
  -- AI 执行器信息
  ai_executor_name    TEXT NOT NULL,
  ai_executor_title   TEXT,
  model         TEXT,
  -- 工作目录
  cwd           TEXT,
  -- 会话 ID（来自 workspaceHostWs 的事件流标识）
  session_id    TEXT,
  -- 提示词长度（字符数）
  prompt_len    INTEGER  DEFAULT 0,
  -- running | success | fail
  status        TEXT     NOT NULL DEFAULT 'running',
  -- 执行结果摘要
  result_msg    TEXT,
  -- 执行起止时间
  started_at    TEXT,
  finished_at   TEXT,
  -- 执行耗时（毫秒）
  duration_ms   INTEGER  DEFAULT 0
);

CREATE TRIGGER IF NOT EXISTS claw_workspace_host_execute_log_updated_at
AFTER UPDATE ON claw_workspace_host_execute_log
BEGIN
  UPDATE claw_workspace_host_execute_log SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS claw_workspace_host_execute_log_tenant_id_idx ON claw_workspace_host_execute_log (tenant_id);
CREATE INDEX IF NOT EXISTS claw_workspace_host_execute_log_user_id_idx ON claw_workspace_host_execute_log (user_id);
CREATE INDEX IF NOT EXISTS claw_workspace_host_execute_log_status_idx ON claw_workspace_host_execute_log (status);
CREATE INDEX IF NOT EXISTS claw_workspace_host_execute_log_created_at_idx ON claw_workspace_host_execute_log (created_at DESC);
`
}
