/** claw_workspace_host — 工作主机 */
export function createWorkspaceHost(): string {
  return `
CREATE TABLE IF NOT EXISTS claw_workspace_host (
  id            INTEGER  PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT     NOT NULL DEFAULT (datetime('now', 'localtime')),
  -- 所属用户 ID（SaaS 多租户隔离）
  tenant_id       INTEGER  NOT NULL DEFAULT 1,
  user_id       INTEGER  NOT NULL DEFAULT 1,
  -- 唯一标识（英文），如 "my-laptop"，在同一用户下唯一
  name          TEXT     NOT NULL,
  -- 显示名称，如 "我的笔记本"
  title         TEXT     NOT NULL,
  -- 连接凭证（前端随机生成），工作主机通过 ?token=xxx 连接
  token         TEXT     NOT NULL UNIQUE,
  -- online | offline
  status        TEXT     NOT NULL DEFAULT 'offline',
  -- 最后活跃时间
  active_at     TEXT,
  -- 已发现的本地 Agent工具列表（JSON 字符串，如 [{name,title},...]）
  ai_executors       TEXT,
  -- 工作主机操作系统信息（连接时由 workspace host 主动上报）
  os_platform        TEXT,
  os_arch            TEXT,
  os_release         TEXT,
  -- 自定义图标图片 URL
  icon               TEXT,
  -- 系统资源统计 JSON（cpu/memory/disk 使用情况），由工作主机客户端定期上报
  system_stats       TEXT
);

CREATE TRIGGER IF NOT EXISTS claw_workspace_host_updated_at
AFTER UPDATE ON claw_workspace_host
BEGIN
  UPDATE claw_workspace_host SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS claw_workspace_host_user_name_idx ON claw_workspace_host (user_id, name);
CREATE INDEX IF NOT EXISTS "claw_workspace_host_tenant_id_idx" ON "claw_workspace_host"(tenant_id);
CREATE INDEX IF NOT EXISTS claw_workspace_host_user_id_idx ON claw_workspace_host (user_id);
`
}
