/**
 * Claw SQLite 增量迁移列表
 * 核心表结构已通过 buildInitSql() 中的 CREATE TABLE IF NOT EXISTS 幂等初始化，
 * 此处仅补录新版本新增列或索引的增量变更。
 *
 * 示例：
 * {
 *   name: 'claw_xxx: add yyy column',
 *   check: async () => h.hasTable('claw_xxx') && !h.hasColumn('claw_xxx', 'yyy'),
 *   execute: async () => { db.exec(`ALTER TABLE claw_xxx ADD COLUMN "yyy" TEXT`) },
 * }
 */

import type { Database } from 'bun:sqlite'
import type { MigrateItem } from '../../../../backend/src/storage/migrate.js'
import { useSqliteManage } from '../../../../backend/src/storage/sqlite/migrate.js'

export function buildMigrations(db: Database): MigrateItem[] {
  const h = useSqliteManage(db)
  return [
    {
      name: 'claw_agent: add agent_type column',
      check: async () =>
        h.hasTable('claw_agent') &&
        !(await h.hasColumn('claw_agent', 'agent_type')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent ADD COLUMN "agent_type" TEXT NOT NULL DEFAULT 'builtin'`
        )
      },
    },
    {
      name: 'claw_agent: add external_config column',
      check: async () =>
        h.hasTable('claw_agent') &&
        !(await h.hasColumn('claw_agent', 'external_config')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_agent ADD COLUMN "external_config" TEXT`)
      },
    },
    {
      name: 'claw_runtime: copy rows to claw_workspace_host',
      check: async () =>
        h.hasTable('claw_runtime') && (await h.hasTable('claw_workspace_host')),
      execute: async () => {
        db.exec(`
          INSERT OR IGNORE INTO claw_workspace_host
            (id, created_at, updated_at, tenant_id, user_id, name, title, token, status, active_at, ai_executors)
          SELECT
            id, created_at, updated_at, tenant_id, user_id, name, title, token, status, active_at, runners
          FROM claw_runtime
        `)
      },
    },
    {
      name: 'claw_workspace_host: rename runners column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        (await h.hasColumn('claw_workspace_host', 'runners')) &&
        !(await h.hasColumn('claw_workspace_host', 'ai_executors')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_workspace_host RENAME COLUMN runners TO ai_executors`
        )
      },
    },
    {
      name: 'claw_workflow: add models column',
      check: async () =>
        h.hasTable('claw_workflow') &&
        !(await h.hasColumn('claw_workflow', 'models')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_workflow ADD COLUMN "models" TEXT NOT NULL DEFAULT '{}'`
        )
      },
    },
    {
      name: 'claw_workspace_host: add os_platform column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        !(await h.hasColumn('claw_workspace_host', 'os_platform')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_workspace_host ADD COLUMN "os_platform" TEXT`)
      },
    },
    {
      name: 'claw_workspace_host: add os_arch column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        !(await h.hasColumn('claw_workspace_host', 'os_arch')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_workspace_host ADD COLUMN "os_arch" TEXT`)
      },
    },
    {
      name: 'claw_workspace_host: add os_release column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        !(await h.hasColumn('claw_workspace_host', 'os_release')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_workspace_host ADD COLUMN "os_release" TEXT`)
      },
    },
    {
      name: 'claw_agent_workflow_setting: add model_overrides column',
      check: async () =>
        h.hasTable('claw_agent_workflow_setting') &&
        !(await h.hasColumn('claw_agent_workflow_setting', 'model_overrides')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_workflow_setting ADD COLUMN "model_overrides" TEXT NOT NULL DEFAULT '{}'`
        )
      },
    },
    {
      name: 'claw_agent_workflow_setting: add agent_fill_inputs column',
      check: async () =>
        h.hasTable('claw_agent_workflow_setting') &&
        !(await h.hasColumn(
          'claw_agent_workflow_setting',
          'agent_fill_inputs'
        )),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_workflow_setting ADD COLUMN "agent_fill_inputs" TEXT NOT NULL DEFAULT '[]'`
        )
      },
    },
    {
      name: 'claw_agent_tool: add title column',
      check: async () =>
        h.hasTable('claw_agent_tool') &&
        !(await h.hasColumn('claw_agent_tool', 'title')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_tool ADD COLUMN "title" TEXT NOT NULL DEFAULT ''`
        )
      },
    },
    {
      name: 'claw_agent_tool: add meta column',
      check: async () =>
        h.hasTable('claw_agent_tool') &&
        !(await h.hasColumn('claw_agent_tool', 'meta')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_tool ADD COLUMN "meta" TEXT NOT NULL DEFAULT '{}'`
        )
      },
    },
    {
      name: 'claw_agent_tool: add msg_id column',
      check: async () =>
        h.hasTable('claw_agent_tool') &&
        !(await h.hasColumn('claw_agent_tool', 'msg_id')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_tool ADD COLUMN "msg_id" INTEGER NOT NULL DEFAULT 0`
        )
      },
    },
    {
      name: 'claw_agent_message: add turn_id column',
      check: async () =>
        h.hasTable('claw_agent_message') &&
        !(await h.hasColumn('claw_agent_message', 'turn_id')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_message ADD COLUMN "turn_id" INTEGER NOT NULL DEFAULT 0`
        )
        db.exec(
          `CREATE INDEX IF NOT EXISTS claw_agent_message_turn_id_idx ON claw_agent_message (turn_id)`
        )
      },
    },
    {
      name: 'claw_agent_message: add status column',
      check: async () =>
        h.hasTable('claw_agent_message') &&
        !(await h.hasColumn('claw_agent_message', 'status')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_agent_message ADD COLUMN "status" TEXT NOT NULL DEFAULT 'done'`
        )
      },
    },
    {
      name: 'claw_workflow: add hook_enable and hook_token columns',
      check: async () =>
        h.hasTable('claw_workflow') &&
        !(await h.hasColumn('claw_workflow', 'hook_enable')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_workflow ADD COLUMN "hook_enable" INTEGER NOT NULL DEFAULT 0`
        )
        db.exec(`ALTER TABLE claw_workflow ADD COLUMN "hook_token" TEXT`)
      },
    },
    {
      name: 'claw_metric_item: ensure unique index',
      check: async () =>
        h.hasTable('claw_metric_item') &&
        !h.hasIndex('claw_metric_item_unique_idx'),
      execute: async () => {
        db.exec(
          `CREATE UNIQUE INDEX IF NOT EXISTS claw_metric_item_unique_idx ON claw_metric_item (project_id, day, name)`
        )
      },
    },
    {
      name: 'claw_agent_workflow_setting: ensure unique index',
      check: async () =>
        h.hasTable('claw_agent_workflow_setting') &&
        !h.hasIndex('claw_agent_workflow_setting_unique_idx'),
      execute: async () => {
        db.exec(
          `CREATE UNIQUE INDEX IF NOT EXISTS claw_agent_workflow_setting_unique_idx ON claw_agent_workflow_setting (tenant_id, user_id, agent_id, workflow_name)`
        )
      },
    },
    {
      name: 'claw_workspace_host: add icon column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        !(await h.hasColumn('claw_workspace_host', 'icon')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_workspace_host ADD COLUMN "icon" TEXT`)
      },
    },
    {
      name: 'claw_mcp: add icon column',
      check: async () =>
        h.hasTable('claw_mcp') && !(await h.hasColumn('claw_mcp', 'icon')),
      execute: async () => {
        db.exec(`ALTER TABLE claw_mcp ADD COLUMN "icon" TEXT`)
      },
    },
    {
      name: 'claw_workspace_host: add system_stats column',
      check: async () =>
        h.hasTable('claw_workspace_host') &&
        !(await h.hasColumn('claw_workspace_host', 'system_stats')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_workspace_host ADD COLUMN "system_stats" TEXT`
        )
      },
    },
    {
      name: 'claw_workflow_log: add logs column',
      check: async () =>
        h.hasTable('claw_workflow_log') &&
        !(await h.hasColumn('claw_workflow_log', 'logs')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_workflow_log ADD COLUMN "logs" TEXT NOT NULL DEFAULT ''`
        )
      },
    },
    {
      name: 'claw_tool_call_log: add source column',
      check: async () =>
        h.hasTable('claw_tool_call_log') &&
        !(await h.hasColumn('claw_tool_call_log', 'source')),
      execute: async () => {
        db.exec(
          `ALTER TABLE claw_tool_call_log ADD COLUMN "source" TEXT NOT NULL DEFAULT ''`
        )
        db.exec(
          `CREATE INDEX IF NOT EXISTS claw_tool_call_log_source_idx ON claw_tool_call_log (source)`
        )
      },
    },
    {
      name: 'claw_backlog: cleanup invalid meta values',
      check: async () =>
        h.hasTable('claw_backlog') &&
        h.hasRowWhere(
          'claw_backlog',
          "meta IS NOT NULL AND meta NOT LIKE '{%'"
        ),
      execute: async () => {
        db.exec(
          "UPDATE claw_backlog SET meta = NULL WHERE meta IS NOT NULL AND meta NOT LIKE '{%'"
        )
      },
    },
  ]
}
