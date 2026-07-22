import type { Database, Statement } from 'bun:sqlite'
import { randomUUID } from 'node:crypto'
import { makeSqlHelper } from '../../../../../backend/src/storage/sqlite.js'
import type {
  AddWorkspaceHostInput,
  AiExecutorInfo,
  WorkspaceHostRow,
  WorkspaceHostSystemInfoInput,
  UpdateWorkspaceHostInput,
} from '../../store/workspaceHost.js'

export class SqliteClawWorkspaceHostStore {
  private sql: (query: string) => Statement
  constructor(db: Database) {
    this.sql = makeSqlHelper(db, (q) => q)
  }

  findAllWorkspaceHosts(tenantId: number, userId: number): WorkspaceHostRow[] {
    return this.sql(
      'SELECT * FROM claw_workspace_host WHERE tenant_id = ? AND user_id = ? ORDER BY id ASC'
    ).all(tenantId, userId) as WorkspaceHostRow[]
  }

  findWorkspaceHostById(id: number): WorkspaceHostRow | undefined {
    return this.sql('SELECT * FROM claw_workspace_host WHERE id = ?').get(
      id
    ) as WorkspaceHostRow | undefined
  }

  findWorkspaceHostByToken(token: string): WorkspaceHostRow | undefined {
    return this.sql('SELECT * FROM claw_workspace_host WHERE token = ?').get(
      token
    ) as WorkspaceHostRow | undefined
  }

  findWorkspaceHostByName(
    tenantId: number,
    userId: number,
    name: string
  ): WorkspaceHostRow | undefined {
    return this.sql(
      'SELECT * FROM claw_workspace_host WHERE tenant_id = ? AND user_id = ? AND name = ?'
    ).get(tenantId, userId, name) as WorkspaceHostRow | undefined
  }

  insertWorkspaceHost(input: AddWorkspaceHostInput): WorkspaceHostRow {
    const now = Date.now()
    const rand = Math.random().toString(36).slice(2, 8)
    const name = input.name ?? `workspace-host-${now}-${rand}`
    const token = input.token ?? randomUUID().replace(/-/g, '')
    const info = this.sql(
      `
      INSERT INTO claw_workspace_host (created_at, updated_at, tenant_id, user_id, name, title, token, status, icon)
      VALUES (datetime('now', 'localtime'), datetime('now', 'localtime'), $tenantId, $userId, $name, $title, $token, 'offline', $icon)
    `
    ).run({
      tenantId: input.tenantId,
      userId: input.userId,
      name,
      title: input.title,
      token,
      icon: input.icon != null ? JSON.stringify(input.icon) : null,
    })
    return this.findWorkspaceHostById(Number(info.lastInsertRowid))!
  }

  updateWorkspaceHost(id: number, input: UpdateWorkspaceHostInput): void {
    const fields: string[] = []
    const params: Record<string, unknown> = { id }

    if (input.title != null) {
      fields.push('title = $title')
      params.title = input.title
    }
    if (input.token != null) {
      fields.push('token = $token')
      params.token = input.token
    }
    if ('aiExecutors' in input) {
      fields.push('ai_executors = $aiExecutors')
      params.aiExecutors =
        input.aiExecutors != null ? JSON.stringify(input.aiExecutors) : null
    }
    if ('icon' in input) {
      fields.push('icon = $icon')
      params.icon = input.icon != null ? JSON.stringify(input.icon) : null
    }

    if (fields.length === 0) return
    this.sql(
      `UPDATE claw_workspace_host SET ${fields.join(', ')} WHERE id = $id`
    ).run(params)
  }

  setWorkspaceHostStatus(id: number, status: 'online' | 'offline'): void {
    if (status === 'online') {
      this.sql(
        `UPDATE claw_workspace_host SET status = ?, active_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(status, id)
    } else {
      this.sql(`UPDATE claw_workspace_host SET status = ? WHERE id = ?`).run(
        status,
        id
      )
    }
  }

  resetAllWorkspaceHostsToOffline(): void {
    this.sql(`UPDATE claw_workspace_host SET status = 'offline'`).run()
  }

  setWorkspaceHostAiExecutors(id: number, aiExecutors: AiExecutorInfo[]): void {
    this.sql(
      `UPDATE claw_workspace_host SET ai_executors = ? WHERE id = ?`
    ).run(JSON.stringify(aiExecutors), id)
  }

  setWorkspaceHostSystemInfo(
    id: number,
    input: WorkspaceHostSystemInfoInput
  ): void {
    // 构建 system_stats JSON，仅包含非空的有效字段
    const stats: Record<string, unknown> = {}
    if (input.hostname != null) stats.hostname = input.hostname
    if (input.cpuModel != null) stats.cpuModel = input.cpuModel
    if (input.cpuCount != null) stats.cpuCount = input.cpuCount
    if (input.memoryTotal != null) stats.memoryTotal = input.memoryTotal
    if (input.memoryUsed != null) stats.memoryUsed = input.memoryUsed
    if (input.diskTotal != null) stats.diskTotal = input.diskTotal
    if (input.diskUsed != null) stats.diskUsed = input.diskUsed
    this.sql(
      `
      UPDATE claw_workspace_host
      SET os_platform = $osPlatform, os_arch = $osArch, os_release = $osRelease,
          system_stats = $systemStats
      WHERE id = $id
    `
    ).run({
      id,
      osPlatform: input.osPlatform ?? null,
      osArch: input.osArch ?? null,
      osRelease: input.osRelease ?? null,
      systemStats: Object.keys(stats).length > 0 ? JSON.stringify(stats) : null,
    })
  }

  deleteWorkspaceHost(id: number): boolean {
    const row = this.findWorkspaceHostById(id)
    if (!row) return false
    this.sql('DELETE FROM claw_workspace_host WHERE id = ?').run(id)
    return true
  }
}
