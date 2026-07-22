import { discoverAiExecutors } from '../cli/connect/index.js'
import { eventBus } from '../event/eventBus.js'
import { createLogger } from '../kernel/logger.js'
import { getParam, setParam } from '../../../backend/src/utils/userParam.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import type {
  AiExecutorInfo,
  WorkspaceHostRow,
} from '../storage/store/index.js'
import {
  createExecuteLog,
  appendJsonRpcPacket,
  finishExecuteLog,
} from '../storage/store/workspaceHostExecuteLogWrite.js'
import {
  AbstractWorkspaceHostController,
  LOCAL_WORKSPACE_HOST_ID,
  type WorkspaceHostDirEntry,
  type WorkspaceHostDirListResult,
  type WorkspaceHostFileStatResult,
  type SendRunAiExecutorOpts,
  type WorkspaceHostShellResult,
} from './controller.js'
import { createHash } from 'node:crypto'
import { spawnSync } from 'child_process'
import { readdirSync, existsSync, statfsSync } from 'fs'
import fs from 'node:fs/promises'
import * as path from 'path'
import * as os from 'node:os'
import { config } from '../../../backend/src/config/index.js'
import { createAcpLogProcessor } from '../util/acp.js'

const logger = createLogger('local-workspace-host')

const LOCAL_WORKSPACE_HOST_PARAM_KEY = 'ClawLocalWorkspaceHostAiExecutors'
const DEFAULT_AI_EXECUTOR_TIMEOUT_MS = 10 * 60_000

interface LocalAiExecutorConfig {
  enable?: boolean
  models?: Record<string, boolean>
}

type LocalAiExecutorConfigMap = Record<string, LocalAiExecutorConfig>

/**
 * 本机工作主机控制器（单例）
 *
 * - aiExecutor 的 name/title/status 缓存在内存（机器级别）
 * - aiExecutor 的 enable 开关按用户存在 params 表
 * - 执行任务通过直接调用 runAiExecutor() 完成，结果通过 workspaceHostWs.emitSessionEvent() 注入事件流
 *   与 WS 工作主机完全兼容，tools 层可无差别调用 waitForSession()
 */
class LocalWorkspaceHostController extends AbstractWorkspaceHostController {
  /** 已发现的本机 aiExecutor（只含 name/title/status，不含 enable） */
  private cachedAiExecutors: AiExecutorInfo[] = []

  async init(): Promise<void> {
    this.cachedAiExecutors = await discoverAiExecutors()
    logger.info(
      `本机 aiExecutor 扫描完成: ${this.cachedAiExecutors.map((e) => e.name).join(', ') || '(无)'}`
    )
  }

  async getWorkspaceHostRow(
    tenantId: number,
    userId: number
  ): Promise<WorkspaceHostRow> {
    const configMap = await this._loadConfigMap(tenantId, userId)
    const aiExecutors: AiExecutorInfo[] = this.cachedAiExecutors.map((e) => ({
      name: e.name,
      title: e.title,
      status: e.status,
      enable:
        configMap[e.name]?.enable !== undefined
          ? configMap[e.name]?.enable
          : true,
      models: mergeModels(e.models, configMap[e.name]?.models),
    }))

    return {
      id: LOCAL_WORKSPACE_HOST_ID,
      created_at: '',
      updated_at: '',
      tenant_id: tenantId,
      user_id: userId,
      name: 'local',
      title: config.lang !== 'en-US' ? '本机' : 'Local',
      token: '',
      status: 'online',
      active_at: null,
      ai_executors: JSON.stringify(aiExecutors),
      os_platform: process.platform,
      os_arch: process.arch,
      os_release: os.release(),
      system_stats: JSON.stringify(collectSystemStats()),
    }
  }

  sendExecute(sessionId: string, opts: SendRunAiExecutorOpts): boolean {
    // 异步执行，立即返回 true
    void this._runAsync(sessionId, opts)
    return true
  }

  async requestSync(_tenantId: number, _userId: number): Promise<boolean> {
    // 后台异步扫描，立即返回避免请求阻塞
    void discoverAiExecutors().then((aiExecutors) => {
      this.cachedAiExecutors = aiExecutors
      logger.info(
        `本机 aiExecutor 重新扫描: ${aiExecutors.map((e) => e.name).join(', ') || '(无)'}`
      )
      eventBus.emit('claw:workspaceHost:aiExecutorsChanged', {
        workspaceHostId: LOCAL_WORKSPACE_HOST_ID,
        workspaceHostTitle: config.lang !== 'en-US' ? '本机' : 'Local',
      })
    })
    return true
  }

  async getSystemInfo(): Promise<{ info?: string; error?: string }> {
    try {
      return { info: getLocalSystemInfoText() }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async executeShell(
    command: string,
    cwd?: string,
    timeoutMs = 60_000
  ): Promise<WorkspaceHostShellResult> {
    const isWindows = process.platform === 'win32'
    const shell = isWindows ? 'cmd' : 'sh'
    const shellArgs = isWindows ? ['/c', command] : ['-c', command]
    const result = spawnSync(shell, shellArgs, {
      cwd: cwd ?? process.cwd(),
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
    })
    const output = (result.stdout ?? '') + (result.stderr ?? '')
    const exitCode = result.status ?? 0
    return {
      output,
      exitCode,
      ...(exitCode !== 0 ? { error: `exit code: ${exitCode}` } : {}),
    }
  }

  async exists(filePath: string): Promise<boolean> {
    try {
      await fs.access(path.resolve(filePath))
      return true
    } catch {
      return false
    }
  }

  async readFile(
    filePath: string,
    opts: { startLine?: number; endLine?: number; maxLimits?: number } = {}
  ): Promise<{ content?: string; error?: string }> {
    try {
      const resolvedPath = path.resolve(filePath)
      const stat = await fs.stat(resolvedPath)
      const sl = opts.startLine ?? -1
      const el = opts.endLine ?? -1
      const ml =
        opts.maxLimits !== undefined
          ? Math.min(opts.maxLimits, 10000)
          : undefined
      const useLineRange = sl !== -1 || el !== -1
      if (!useLineRange && stat.size > 256 * 1024 && ml === undefined) {
        return {
          error: `File too large: ${stat.size} bytes. Use startLine/endLine to read in parts.`,
        }
      }

      let content: string
      if (useLineRange) {
        const raw = await fs.readFile(resolvedPath, 'utf8')
        const lines = raw.split('\n')
        const from = sl !== -1 ? sl - 1 : 0
        const to = el !== -1 ? el : lines.length
        content = lines.slice(from, to).join('\n')
      } else if (ml !== undefined) {
        content = await readTextPrefix(resolvedPath, ml)
      } else {
        content = await fs.readFile(resolvedPath, 'utf8')
      }
      if (ml !== undefined && content.length > ml) {
        return {
          error: `Content length ${content.length} exceeds maxLimits ${ml}. Use startLine/endLine to read in parts.`,
        }
      }
      return { content }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async stat(filePath: string): Promise<WorkspaceHostFileStatResult> {
    const resolvedPath = path.resolve(filePath)
    try {
      const stat = await fs.stat(resolvedPath)
      return {
        exists: true,
        path: resolvedPath,
        type: stat.isFile()
          ? 'file'
          : stat.isDirectory()
            ? 'directory'
            : 'other',
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return { exists: false, path: resolvedPath }
      return {
        exists: false,
        path: resolvedPath,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async listDir(
    dirPath: string,
    opts: {
      recursive?: boolean
      maxDepth?: number
      include?: string
      limit?: number
    } = {}
  ): Promise<WorkspaceHostDirListResult> {
    const resolvedPath = path.resolve(dirPath)
    try {
      const stat = await fs.stat(resolvedPath)
      if (!stat.isDirectory()) {
        return { path: resolvedPath, error: `Not a directory: ${dirPath}` }
      }
      const entries: WorkspaceHostDirEntry[] = []
      const includeRegex = opts.include ? globToRegex(opts.include) : null
      const limit = Math.max(1, Math.min(opts.limit ?? 200, 1000))
      await collectDirEntries(resolvedPath, {
        recursive: opts.recursive === true,
        maxDepth: Math.max(1, opts.maxDepth ?? 1),
        includeRegex,
        limit,
        entries,
      })
      return {
        path: resolvedPath,
        entries,
        truncated: entries.length >= limit,
      }
    } catch (err) {
      return {
        path: resolvedPath,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async writeFile(
    filePath: string,
    content: string,
    append: boolean
  ): Promise<{ error?: string }> {
    try {
      const resolvedPath = path.resolve(filePath)
      await fs.mkdir(path.dirname(resolvedPath), { recursive: true })
      await fs.writeFile(resolvedPath, content, {
        encoding: 'utf8',
        flag: append ? 'a' : 'w',
      })
      return {}
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async writeFileStart(
    filePath: string,
    _size: number,
    _sha256: string,
    _chunkSize: number
  ): Promise<{ uploadId?: string; success?: boolean; error?: string }> {
    try {
      const resolvedPath = path.resolve(filePath)
      await fs.mkdir(path.dirname(resolvedPath), { recursive: true })
      await fs.writeFile(resolvedPath, '')
      return { uploadId: `${Date.now()}:${resolvedPath}`, success: true }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async writeFileChunk(
    filePath: string,
    _uploadId: string | undefined,
    _offset: number,
    contentBase64: string,
    bytes: number
  ): Promise<{ success?: boolean; bytes?: number; error?: string }> {
    try {
      const resolvedPath = path.resolve(filePath)
      const buffer = Buffer.from(contentBase64, 'base64')
      if (buffer.length !== bytes) {
        return {
          error: `Chunk size mismatch: expected ${bytes}, got ${buffer.length}`,
        }
      }
      await fs.appendFile(resolvedPath, buffer)
      return { success: true, bytes: buffer.length }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async writeFileFinish(
    filePath: string,
    _uploadId: string | undefined,
    size: number,
    sha256: string
  ): Promise<{
    success?: boolean
    size?: number
    sha256?: string
    error?: string
  }> {
    try {
      const resolvedPath = path.resolve(filePath)
      const stat = await fs.stat(resolvedPath)
      const actualSha256 = await sha256File(resolvedPath)
      if (stat.size !== size || actualSha256 !== sha256) {
        return {
          success: false,
          size: stat.size,
          sha256: actualSha256,
          error: 'File transfer verification failed',
        }
      }
      return { success: true, size: stat.size, sha256: actualSha256 }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async grep(
    pattern: string,
    searchPath: string,
    opts: { recursive?: boolean; ignoreCase?: boolean; include?: string } = {}
  ): Promise<{ output?: string; error?: string }> {
    try {
      const resolvedPath = path.resolve(searchPath)
      const regex = new RegExp(pattern, opts.ignoreCase ? 'i' : '')
      const includeRegex = opts.include ? globToRegex(opts.include) : null
      const files: string[] = []
      const stat = await fs.stat(resolvedPath)
      if (stat.isFile()) {
        files.push(resolvedPath)
      } else if (stat.isDirectory()) {
        await collectFiles(
          resolvedPath,
          opts.recursive !== false,
          includeRegex,
          files
        )
      }

      const results: string[] = []
      for (const file of files) {
        try {
          const content = await fs.readFile(file, 'utf8')
          const lines = content.split('\n')
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i]!))
              results.push(`${file}:${i + 1}:${lines[i]}`)
          }
        } catch {
          // skip unreadable files
        }
      }
      if (results.length === 0) return { output: '(no matches)' }
      const maxLines = 50
      if (results.length > maxLines) {
        return {
          output: `Results truncated to ${maxLines} lines (${results.length} total):\n${results.slice(0, maxLines).join('\n')}`,
        }
      }
      return { output: results.join('\n') }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  async setAiExecutorEnable(
    name: string,
    enable: boolean,
    tenantId: number,
    userId: number
  ): Promise<void> {
    const configMap = await this._loadConfigMap(tenantId, userId)
    configMap[name] = { ...(configMap[name] ?? {}), enable }
    await setParam(
      tenantId,
      userId,
      LOCAL_WORKSPACE_HOST_PARAM_KEY,
      JSON.stringify(configMap)
    )
  }

  async setAiExecutorModelEnable(
    name: string,
    model: string,
    enable: boolean,
    tenantId: number,
    userId: number
  ): Promise<void> {
    const configMap = await this._loadConfigMap(tenantId, userId)
    const current = configMap[name] ?? {}
    configMap[name] = {
      ...current,
      models: { ...(current.models ?? {}), [model]: enable },
    }
    await setParam(
      tenantId,
      userId,
      LOCAL_WORKSPACE_HOST_PARAM_KEY,
      JSON.stringify(configMap)
    )
  }

  /** 返回已缓存的 aiExecutor 列表（含用户 enable 状态） */
  async getAiExecutors(
    tenantId: number,
    userId: number
  ): Promise<AiExecutorInfo[]> {
    const row = await this.getWorkspaceHostRow(tenantId, userId)
    return safeJsonParse(row.ai_executors, [], 'localController.aiExecutors')
  }

  // ── private ──────────────────────────────────────────────────────────────

  private async _loadConfigMap(
    tenantId: number,
    userId: number
  ): Promise<LocalAiExecutorConfigMap> {
    const raw = await getParam(
      tenantId,
      userId,
      LOCAL_WORKSPACE_HOST_PARAM_KEY,
      ''
    )
    if (!raw) return {}
    const parsed = safeJsonParse<Record<string, unknown>>(
      raw,
      {},
      'localController.aiExecutors'
    )
    const result: LocalAiExecutorConfigMap = {}
    for (const [name, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') {
        result[name] = { enable: value }
        continue
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const obj = value as {
        enable?: unknown
        models?: Record<string, unknown>
      }
      const models: Record<string, boolean> = {}
      if (obj.models && typeof obj.models === 'object') {
        for (const [modelName, modelEnable] of Object.entries(obj.models)) {
          if (typeof modelEnable === 'boolean') models[modelName] = modelEnable
        }
      }
      result[name] = {
        ...(typeof obj.enable === 'boolean' ? { enable: obj.enable } : {}),
        ...(Object.keys(models).length > 0 ? { models } : {}),
      }
    }
    return result
  }

  private async _runAsync(
    sessionId: string,
    opts: SendRunAiExecutorOpts
  ): Promise<void> {
    // 延迟 import 避免循环依赖（workspaceHost.ts → websocket/workspaceHost ← localController → workspaceHost.ts）
    const { getClawWorkspaceHostWs } = await import('../index.js')
    const { runAiExecutor } = await import('../cli/connect/index.js')
    const workspaceHostWs = getClawWorkspaceHostWs()

    // 创建执行日志记录
    const logRow = createExecuteLog({
      tenantId: opts.tenantId ?? 1,
      userId: opts.userId ?? 1,
      workspaceHostId: LOCAL_WORKSPACE_HOST_ID,
      workspaceHostName: 'local',
      workspaceHostTitle: config.lang !== 'en-US' ? '本机' : 'Local',
      aiExecutorName: opts.name,
      aiExecutorTitle: opts.name,
      model: opts.model,
      cwd: opts.cwd,
      sessionId,
      promptLen: (opts.prompt ?? '').length,
    })
    const logId = logRow.id

    // 注入 started 事件
    workspaceHostWs.emitSessionEvent(sessionId, { type: 'started', sessionId })

    const acpLog = createAcpLogProcessor()
    acpLog.onOutput((packetStr) => {
      workspaceHostWs.emitSessionEvent(sessionId, {
        type: 'progress', sessionId, progressType: 'acpJsonRpc', message: packetStr,
      })
    })

    try {
      const timeoutMs =
        opts.timeoutMs ??
        (Number(process.env.CLAW_AI_EXECUTOR_TIMEOUT_MS || 0) ||
          DEFAULT_AI_EXECUTOR_TIMEOUT_MS)

      const result = await withTimeout(
        runAiExecutor({
          name: opts.name,
          prompt: opts.prompt,
          cwd: opts.cwd,
          model: opts.model,
          sessionContinueId: opts.sessionContinueId,
          agentLogger: opts.agentLogger,
          onProgress: (msg) => {
            if (!msg) return
            // 原始 JSONRPC 数据包写入日志文件
            if (msg.contentType === 'acpJsonRpc' && msg.acpJsonRpc) {
              const packet = msg.acpJsonRpc as { direction: 'clientToAgent' | 'agentToClient'; message: unknown }
              appendJsonRpcPacket(logId, packet.direction, packet.message)
            }

            if (msg.contentType === 'think') {
              workspaceHostWs.emitSessionEvent(sessionId, { type: 'progress', sessionId, progressType: 'think', message: msg.content })
              return
            }

            if (msg.contentType === 'acpJsonRpc') {
              acpLog.input(msg.content)
              return
            }

            // 其他类型先刷 acp 合并缓冲，再透传
            acpLog.flush()
            workspaceHostWs.emitSessionEvent(sessionId, {
              type: 'progress', sessionId, progressType: msg.contentType || 'message', message: msg.content,
              level: msg.level as any, source: msg.source,
              ...(msg.stageEvent ? { fileOp: msg.stageEvent.type === 'start' ? 'start' : 'end', filePath: msg.stageEvent.path, fileSuccess: msg.stageEvent.success } : {}),
            })
          },
        }),
        timeoutMs,
        `AiExecutor "${opts.name}" timed out after ${Math.round(timeoutMs / 1000)}s`
      )
      acpLog.flush()

      // 更新日志为成功
      const durationMs = logRow.started_at
        ? Date.now() - new Date(logRow.started_at).getTime()
        : 0
      finishExecuteLog(logId, {
        status: 'success',
        resultMsg: result ? result.slice(0, 500) : undefined,
        durationMs,
        finishedAt: new Date().toISOString(),
      })

      // 生成 git diff（含新建文件）：遍历 codespace 下各 git 仓库子目录
      // 对每个仓库：stage all → diff --cached → reset，结果以 JSON map 发送
      try {
        const cwd = opts.cwd ?? process.cwd()
        let repoDirs: { name: string; path: string }[]
        try {
          const entries = readdirSync(cwd, { withFileTypes: true })
          const gitSubdirs = entries
            .filter((e) => e.isDirectory())
            .filter((e) => existsSync(path.join(cwd, e.name, '.git')))
          if (gitSubdirs.length > 0) {
            // 有子仓库时扫描子仓库；若 cwd 本身也是 git 仓库则一并包含
            repoDirs = gitSubdirs.map((e) => ({
              name: e.name,
              path: path.join(cwd, e.name),
            }))
            if (existsSync(path.join(cwd, '.git'))) {
              repoDirs.unshift({ name: '<codespace>', path: cwd })
            }
          } else {
            repoDirs = [{ name: '<codespace>', path: cwd }]
          }
        } catch {
          repoDirs = [{ name: '<codespace>', path: cwd }]
        }
        const diffs: Record<string, string> = {}
        for (const repo of repoDirs) {
          spawnSync('git', ['add', '-A'], {
            cwd: repo.path,
            encoding: 'utf8',
            timeout: 10_000,
          })
          const diffResult = spawnSync('git', ['diff', '--cached'], {
            cwd: repo.path,
            encoding: 'utf8',
            timeout: 10_000,
          })
          spawnSync('git', ['reset', 'HEAD', '--', '.'], {
            cwd: repo.path,
            encoding: 'utf8',
            timeout: 10_000,
          })
          const content =
            diffResult.status === 0 ? (diffResult.stdout ?? '') : ''
          if (content.trim()) {
            diffs[repo.name] = content
          }
        }
        if (Object.keys(diffs).length > 0) {
          const totalChars = Object.values(diffs).reduce(
            (s, d) => s + d.length,
            0
          )
          workspaceHostWs.emitSessionEvent(sessionId, {
            type: 'progress',
            sessionId,
            progressType: 'diff',
            message: JSON.stringify(diffs),
          })
          logger.info(
            `[local] diff sent: ${Object.keys(diffs).length} repos, ${totalChars} chars total`
          )
        }
      } catch {
        // git diff 失败时静默忽略（非 git 目录等情况）
      }

      workspaceHostWs.emitSessionEvent(sessionId, {
        type: 'success',
        sessionId,
        message: result,
      })
    } catch (err) {
      acpLog.flush()
      const msg = err instanceof Error ? err.message : String(err)
      workspaceHostWs.emitSessionEvent(sessionId, {
        type: 'fail',
        sessionId,
        message: msg,
      })
      // 更新日志为失败
      finishExecuteLog(logId, {
        status: 'fail',
        resultMsg: msg.slice(0, 500),
        durationMs: logRow.started_at
          ? Date.now() - new Date(logRow.started_at).getTime()
          : 0,
        finishedAt: new Date().toISOString(),
      })
    }
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function mergeModels(
  incoming: AiExecutorInfo['models'],
  modelEnableMap?: Record<string, boolean>
): NonNullable<AiExecutorInfo['models']> {
  const source =
    incoming && incoming.length > 0
      ? incoming
      : [{ name: 'default', title: 'default' }]
  return source.map((model) => ({
    name: model.name,
    title: model.title ?? model.name,
    enable:
      modelEnableMap?.[model.name] !== undefined
        ? modelEnableMap[model.name]
        : model.enable !== false,
  }))
}

export const localWorkspaceHostController = new LocalWorkspaceHostController()

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256')
  const file = await fs.open(filePath, 'r')
  const buffer = Buffer.alloc(1024 * 1024)
  try {
    let bytesRead = 0
    do {
      const result = await file.read(buffer, 0, buffer.length, null)
      bytesRead = result.bytesRead
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead))
    } while (bytesRead > 0)
  } finally {
    await file.close()
  }
  return hash.digest('hex')
}

async function readTextPrefix(
  filePath: string,
  maxChars: number
): Promise<string> {
  const file = await fs.open(filePath, 'r')
  const buffer = Buffer.alloc(Math.max(1, maxChars))
  try {
    const result = await file.read(buffer, 0, buffer.length, 0)
    return buffer.subarray(0, result.bytesRead).toString('utf8')
  } finally {
    await file.close()
  }
}

/** 收集本机系统资源统计（CPU/内存/磁盘） */
export function collectSystemStats(): {
  hostname: string
  cpuModel: string
  cpuCount: number
  memoryTotal: number
  memoryUsed: number
  diskTotal: number
  diskUsed: number
} {
  const cpus = os.cpus()
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  let diskTotal = 0
  let diskUsed = 0
  try {
    const targetPath = process.platform === 'win32' ? 'C:\\' : '/'
    const stat = statfsSync(targetPath)
    diskTotal = stat.blocks * stat.bsize
    const diskFree = stat.bavail * stat.bsize
    diskUsed = diskTotal - diskFree
  } catch {
    // disk stats not available
  }
  return {
    hostname: os.hostname(),
    cpuModel: cpus[0]?.model ?? 'unknown',
    cpuCount: cpus.length,
    memoryTotal: totalMem,
    memoryUsed: totalMem - freeMem,
    diskTotal,
    diskUsed,
  }
}

export function getLocalSystemInfoText(): string {
  const cpus = os.cpus()
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const toMB = (b: number) => (b / 1024 / 1024).toFixed(1)
  return [
    `hostname: ${os.hostname()}`,
    `platform: ${os.platform()} (${os.type()} ${os.release()})`,
    `arch: ${os.arch()}`,
    `uptime: ${Math.floor(os.uptime() / 3600)}h ${Math.floor((os.uptime() % 3600) / 60)}m`,
    `cpus: ${cpus.length}x ${cpus[0]?.model ?? 'unknown'}`,
    `memory: total=${toMB(totalMem)}MB free=${toMB(freeMem)}MB used=${toMB(totalMem - freeMem)}MB`,
  ].join('\n')
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/\\\\]*')
    .replace(/\?/g, '[^/\\\\]')
  return new RegExp(escaped + '$', 'i')
}

async function collectFiles(
  dir: string,
  recursive: boolean,
  includeRegex: RegExp | null,
  results: string[]
): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory() && recursive) {
      await collectFiles(full, recursive, includeRegex, results)
    } else if (entry.isFile()) {
      if (!includeRegex || includeRegex.test(entry.name)) results.push(full)
    }
  }
}

async function collectDirEntries(
  dir: string,
  opts: {
    recursive: boolean
    maxDepth: number
    includeRegex: RegExp | null
    limit: number
    entries: WorkspaceHostDirEntry[]
  },
  depth = 1
): Promise<void> {
  if (opts.entries.length >= opts.limit) return
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (opts.entries.length >= opts.limit) return
    const full = path.join(dir, entry.name)
    const stat = await fs.stat(full)
    const type = entry.isFile()
      ? 'file'
      : entry.isDirectory()
        ? 'directory'
        : 'other'
    if (!opts.includeRegex || opts.includeRegex.test(entry.name)) {
      opts.entries.push({
        name: entry.name,
        path: full,
        type,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      })
    }
    if (opts.recursive && entry.isDirectory() && depth < opts.maxDepth) {
      await collectDirEntries(full, opts, depth + 1)
    }
  }
}
