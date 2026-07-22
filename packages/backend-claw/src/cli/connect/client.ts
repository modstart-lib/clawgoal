/**
 * clawgoal connector --url <ws-url>
 *
 * Standalone connector client that does NOT start the backend HTTP server.
 * Connects to a remote backend via WebSocket, discovers local AI executors
 * and executes runAiExecutor requests on demand.
 *
 * Protocol (socket.io events):
 *   Server → Client:  connected, pong, syncAiExecutor, runAiExecutor
 *   Client → Server:  ping, syncAiExecutor, runAiExecutorStarted,
 *                     runAiExecutorProgress, runAiExecutorSuccess, runAiExecutorFail
 */

import { spawnSync } from 'child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'fs'
import * as path from 'path'
import * as os from 'os'
import { Command } from 'commander'
import { io, type Socket } from 'socket.io-client'
import {
  discoverAiExecutors,
  runAiExecutor,
  type AiExecutorInfo,
} from './executors.js'
import type { ProgressMessage } from './types.js'
import {
  grepForRequest,
  listDirForRequest,
  readTextFileForRequest,
  sha256FileSync,
  statPathForRequest,
} from './workspaceHostFileRequest.js'
import { createAcpLogProcessor, acpToolOperationFromPacket } from '../../util/acp.js'

export type { AiExecutorInfo }

const LOG_PREFIX = '[workspace-host]'

function formatLog(icon: string, action: string, detail = ''): string {
  return `${LOG_PREFIX} ${icon} ${action}${detail ? ` | ${detail}` : ''}`
}

function logInfo(icon: string, action: string, detail = ''): void {
  console.log(formatLog(icon, action, detail))
}

function logWarn(icon: string, action: string, detail = ''): void {
  console.warn(formatLog(icon, action, detail))
}

function logError(icon: string, action: string, detail = ''): void {
  console.error(formatLog(icon, action, detail))
}

function shortId(id?: string): string {
  return id ? id.slice(0, 8) : '-'
}

function oneLine(value: unknown, maxLen = 160): string {
  const text = String(value ?? '-')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text || '-'
}

function formatResult(success: boolean): string {
  return success ? 'ok' : 'failed'
}

function progressTypeFromToolKind(
  kind?: string
): 'fileRead' | 'fileWrite' | 'command' | 'other' {
  if (kind === 'read') return 'fileRead'
  if (kind === 'edit') return 'fileWrite'
  if (kind === 'run') return 'command'
  return 'other'
}

// ─── Workspace Host Client ──────────────────────────────────────────────────

export function parseWorkspaceHostConnectUrl(
  rawUrl: string,
  token?: string
): { baseUrl: string; path: string; token: string } {
  const u = new URL(rawUrl)
  const normalizedPath = u.pathname.replace(/\/+$/, '')
  const basePath = '/api/websocket/workspaceHost'
  let path = normalizedPath || basePath
  let resolvedToken = token ?? ''

  if (normalizedPath.startsWith(`${basePath}/`)) {
    resolvedToken = decodeURIComponent(
      normalizedPath.slice(basePath.length + 1)
    )
    path = basePath
  }

  if (!resolvedToken) {
    const queryToken = u.searchParams.get('token')
    if (queryToken) resolvedToken = queryToken
  }

  return {
    baseUrl: `${u.protocol}//${u.host}`,
    path,
    token: resolvedToken,
  }
}

class WorkspaceHostCli {
  private socket: Socket | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private systemInfoTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private readonly baseUrl: string
  private readonly path: string
  private readonly token: string
  private aiOutputOpen = false
  private aiOutputKey = ''
  private aiOperationSeq = 0
  private aiOperationLog = new Map<string, string>()


  constructor(rawUrl: string, token?: string) {
    const parsed = parseWorkspaceHostConnectUrl(rawUrl, token)
    this.baseUrl = parsed.baseUrl
    this.path = parsed.path
    this.token = parsed.token
  }

  start(): void {
    this.stopped = false
    this._connect()
  }

  private _connect(): void {
    if (this.stopped) return

    logInfo('🔌', 'connect', `${this.baseUrl}${this.path}`)

    this.socket = io(this.baseUrl, {
      path: this.path,
      transports: ['websocket'],
      reconnection: false,
      auth: {
        token: this.token,
        systemInfo: getWorkspaceHostSystemInfo(),
      },
    })

    this.socket.on('connect', () => {
      logInfo('✅', 'socket connected', `id=${this.socket?.id ?? '-'}`)
      const sysInfo = getWorkspaceHostSystemInfo()
      this.socket?.emit('systemInfoReport', { systemInfo: sysInfo })
      this.socket?.emit('auth', {
        token: this.token,
        systemInfo: sysInfo,
      })
    })

    this.socket.on('authSuccess', () => {
      logInfo('🔐', 'auth success')
    })

    this.socket.on(
      'connected',
      (data: { workspaceHostId: number; title: string }) => {
        logInfo(
          '🟢',
          'online',
          `id=${data.workspaceHostId} title="${data.title}"`
        )
        this._startPing()
      }
    )

    // Server → client: request AI executor list
    this.socket.on('syncAiExecutor', async () => {
      const aiExecutors = await discoverAiExecutors()
      logInfo(
        '🧰',
        'executors synced',
        `count=${aiExecutors.length} names=${aiExecutors.map((c) => c.name).join(', ') || 'none'}`
      )
      this.socket?.emit('syncAiExecutor', { aiExecutors })
    })

    // Server → client: pong response
    this.socket.on('pong', () => {
      logInfo('💓', 'heartbeat ok')
    })

    // Server → client: run an AI executor
    this.socket.on(
      'runAiExecutor',
      async (data: {
        sessionId: string
        name: string
        prompt: string
        model?: string
        sessionContinueId?: string
        cwd?: string
      }) => {
        const { sessionId, name, prompt, model, sessionContinueId, cwd } = data
        this.flushAiOutput()
        logInfo(
          '🤖',
          'ai start',
          `session=${shortId(sessionId)} name=${name} model=${model || 'default'} cwd=${cwd ?? '-'} prompt="${oneLine(prompt, 80)}"`
        )

        if (!prompt || !prompt.trim()) {
          const errMsg = `AI executor "${name}" requires a non-empty prompt`
          logError(
            '⛔',
            'ai rejected',
            `session=${shortId(sessionId)} ${errMsg}`
          )
          this.socket?.emit('runAiExecutorFail', { sessionId, message: errMsg })
          return
        }

        this.socket?.emit('runAiExecutorStarted', { sessionId })

        const acpLog = createAcpLogProcessor()
        acpLog.onOutput((packetStr) => {
          this.socket?.emit('runAiExecutorProgress', { sessionId, progressType: 'acpJsonRpc', message: packetStr })
        })

        let output: string
        try {
          output = await runAiExecutor({
            name,
            prompt,
            model,
            cwd,
            sessionContinueId,
            onProgress: (msg) => {
              if (!msg) return
              // 副作用（基于原始 msg）
              if (msg.stageEvent) this.writeAiOperation(name, msg.stageEvent)
              if (msg.contentType === 'acpJsonRpc' && msg.acpJsonRpc) {
                const op = acpToolOperationFromPacket(msg.acpJsonRpc)
                if (op) this.writeAiOperation(name, op)
              }
              if (!msg.contentType) this.writeAiOutput(name, msg)

              if (msg.contentType === 'think') {
                this.socket?.emit('runAiExecutorProgress', { sessionId, progressType: 'think', message: msg.content })
                return
              }

              if (msg.contentType === 'acpJsonRpc') {
                acpLog.input(msg.content)
                return
              }

              // 其他类型先刷 acp 合并缓冲，再透传
              acpLog.flush()
              this.socket?.emit('runAiExecutorProgress', { sessionId, progressType: msg.contentType || 'message', message: msg.content })
            },
          })
          acpLog.flush()

          // 生成 git diff，让服务端知道本次执行改动了哪些文件
          // codespace 下可能含多个 git 仓库子目录，需逐一采集
          try {
            const rootCwd = cwd ?? process.cwd()
            let repoDirs: { name: string; path: string }[]
            try {
              const entries = readdirSync(rootCwd, { withFileTypes: true })
              const gitSubdirs = entries
                .filter((e) => e.isDirectory())
                .filter((e) => existsSync(path.join(rootCwd, e.name, '.git')))
              if (gitSubdirs.length > 0) {
                // 有子仓库时扫描子仓库；若 rootCwd 本身也是 git 仓库则一并包含
                repoDirs = gitSubdirs.map((e) => ({
                  name: e.name,
                  path: path.join(rootCwd, e.name),
                }))
                if (existsSync(path.join(rootCwd, '.git'))) {
                  repoDirs.unshift({
                    name: '<codespace>',
                    path: rootCwd,
                  })
                }
              } else {
                repoDirs = [{ name: '<codespace>', path: rootCwd }]
              }
            } catch {
              repoDirs = [{ name: '<codespace>', path: rootCwd }]
            }
            const diffs: Record<string, string> = {}
            for (const repo of repoDirs) {
              const diffResult = spawnSync('git', ['diff', 'HEAD'], {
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
              this.socket?.emit('runAiExecutorProgress', {
                sessionId,
                progressType: 'diff',
                message: JSON.stringify(diffs),
              })
              this.flushAiOutput()
              logInfo(
                '🧾',
                'diff sent',
                `repos=${Object.keys(diffs).length} chars=${totalChars}`
              )
            }
          } catch {
            // git diff 失败时静默忽略（非 git 目录等情况）
          }

          const summary = output.trim().slice(0, 2000)
          this.socket?.emit('runAiExecutorSuccess', {
            sessionId,
            message: summary,
          })
          this.flushAiOutput()
          logInfo('✅', 'ai success', `session=${shortId(sessionId)}`)
        } catch (err) {
          acpLog.flush()
          const message = err instanceof Error ? err.message : String(err)
          this.socket?.emit('runAiExecutorFail', {
            sessionId,
            message: message.slice(0, 500),
          })
          this.flushAiOutput()
          logError(
            '❌',
            'ai failed',
            `session=${shortId(sessionId)} error=${oneLine(message, 200)}`
          )
        }
      }
    )

    // Server → client: query system information
    this.socket.on('systemInfoRequest', (data: { requestId: string }) => {
      const requestId = data?.requestId
      try {
        const sysInfo = getWorkspaceHostSystemInfo()
        const toGB = (b: number) => (b / 1024 / 1024 / 1024).toFixed(1)
        const info = [
          `hostname: ${sysInfo.hostname}`,
          `platform: ${os.platform()} (${os.type()} ${os.release()})`,
          `arch: ${os.arch()}`,
          `uptime: ${Math.floor(os.uptime() / 3600)}h ${Math.floor((os.uptime() % 3600) / 60)}m`,
          `cpus: ${sysInfo.cpuCount}x ${sysInfo.cpuModel}`,
          `memory: total=${toGB(sysInfo.memoryTotal)}GB free=${toGB(sysInfo.memoryTotal - sysInfo.memoryUsed)}GB used=${toGB(sysInfo.memoryUsed)}GB`,
          `disk: total=${toGB(sysInfo.diskTotal)}GB used=${toGB(sysInfo.diskUsed)}GB free=${toGB(sysInfo.diskTotal - sysInfo.diskUsed)}GB`,
        ].join('\n')
        this.socket?.emit('systemInfoResult', { requestId, info })
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err)
        this.socket?.emit('systemInfoResult', { requestId, error })
      }
    })

    // Server → client: execute shell command
    this.socket.on(
      'shellRequest',
      (data: {
        requestId: string
        command: string
        cwd?: string
        timeoutMs?: number
      }) => {
        const { requestId, command, cwd, timeoutMs } = data ?? {}
        try {
          const isWindows = process.platform === 'win32'
          const shell = isWindows ? 'cmd' : 'sh'
          const shellArgs = isWindows ? ['/c', command] : ['-c', command]
          const result = spawnSync(shell, shellArgs, {
            cwd: cwd ?? process.cwd(),
            encoding: 'utf8',
            timeout: timeoutMs ?? 60_000,
            maxBuffer: 2 * 1024 * 1024,
          })
          const rawOutput = (result.stdout ?? '') + (result.stderr ?? '')
          const MAX = 10_000
          let output =
            rawOutput.length > MAX
              ? rawOutput.slice(0, MAX) +
                `\n... (truncated, ${rawOutput.length} chars total)`
              : rawOutput
          if (!output || output.trim() === '') {
            output = 'Command executed successfully. (No output)'
          }
          this.socket?.emit('shellResult', {
            requestId,
            output,
            exitCode: result.status ?? 0,
          })
          logInfo(
            '🖥️',
            'shell',
            `id=${shortId(requestId)} ${formatResult((result.status ?? 0) === 0)} exit=${result.status ?? 0} out=${output.length} cwd=${cwd ?? '-'} cmd="${oneLine(command, 160)}"`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '🖥️',
            'shell',
            `id=${shortId(requestId)} failed error=${oneLine(error, 200)} cmd="${oneLine(command, 120)}"`
          )
          this.socket?.emit('shellResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileReadRequest',
      (data: {
        requestId: string
        path: string
        startLine?: number
        endLine?: number
        maxLimits?: number
      }) => {
        const { requestId, path: filePath } = data ?? {}
        const rangeInfo =
          data?.startLine !== undefined || data?.endLine !== undefined
            ? ` lines=${data.startLine ?? '-'}-${data.endLine ?? '-'}`
            : ''
        try {
          const content = readTextFileForRequest(filePath, data)
          this.socket?.emit('fileReadResult', { requestId, content })
          logInfo(
            '📖',
            'file read',
            `id=${shortId(requestId)} ok bytes=${content.length} path=${filePath}${rangeInfo}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '📖',
            'file read',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileReadResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileStatRequest',
      (data: { requestId: string; path: string }) => {
        const { requestId, path: filePath } = data ?? {}
        try {
          const result = statPathForRequest(filePath)
          this.socket?.emit('fileStatResult', { requestId, ...result })
          logInfo(
            '🔎',
            'file stat',
            `id=${shortId(requestId)} exists=${result.exists}${result.exists ? ` type=${result.type} size=${result.size}` : ''} path=${filePath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '🔎',
            'file stat',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileStatResult', {
            requestId,
            exists: false,
            path: filePath,
            error,
          })
        }
      }
    )

    this.socket.on(
      'dirListRequest',
      (data: {
        requestId: string
        path: string
        recursive?: boolean
        maxDepth?: number
        include?: string
        limit?: number
      }) => {
        const { requestId, path: dirPath } = data ?? {}
        try {
          const result = listDirForRequest(dirPath, data)
          this.socket?.emit('dirListResult', { requestId, ...result })
          logInfo(
            '📁',
            'dir list',
            `id=${shortId(requestId)} entries=${(result.entries ?? []).length} truncated=${result.truncated} depth=${data?.maxDepth ?? 1} path=${dirPath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '📁',
            'dir list',
            `id=${shortId(requestId)} failed path=${dirPath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('dirListResult', {
            requestId,
            path: dirPath,
            error,
          })
        }
      }
    )

    this.socket.on(
      'grepRequest',
      (data: {
        requestId: string
        pattern: string
        path: string
        recursive?: boolean
        ignoreCase?: boolean
        include?: string
      }) => {
        const { requestId, pattern, path: searchPath } = data ?? {}
        try {
          const output = grepForRequest(pattern, searchPath, data)
          this.socket?.emit('grepResult', { requestId, output })
          logInfo(
            '🔍',
            'grep',
            `id=${shortId(requestId)} out=${output.length} path=${searchPath} pattern="${oneLine(pattern, 100)}"`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '🔍',
            'grep',
            `id=${shortId(requestId)} failed path=${searchPath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('grepResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileWriteRequest',
      (data: {
        requestId: string
        path: string
        content?: string
        append?: boolean
      }) => {
        const {
          requestId,
          path: filePath,
          content = '',
          append = false,
        } = data ?? {}
        try {
          const resolvedPath = path.resolve(filePath)
          mkdirSync(path.dirname(resolvedPath), { recursive: true })
          writeFileSync(resolvedPath, content, {
            encoding: 'utf8',
            flag: append ? 'a' : 'w',
          })
          this.socket?.emit('fileWriteResult', { requestId })
          logInfo(
            '✍️',
            'file write',
            `id=${shortId(requestId)} ok bytes=${content.length} append=${append} path=${filePath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '✍️',
            'file write',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileWriteResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileWriteStartRequest',
      (data: {
        requestId: string
        path: string
        size?: number
        sha256?: string
        chunkSize?: number
      }) => {
        const { requestId, path: filePath } = data ?? {}
        try {
          const resolvedPath = path.resolve(filePath)
          mkdirSync(path.dirname(resolvedPath), { recursive: true })
          writeFileSync(resolvedPath, '')
          this.socket?.emit('fileWriteStartResult', {
            requestId,
            uploadId: requestId,
            success: true,
          })
          logInfo(
            '📤',
            'upload start',
            `id=${shortId(requestId)} ok size=${data?.size ?? '-'} chunk=${data?.chunkSize ?? '-'} path=${filePath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '📤',
            'upload start',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileWriteStartResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileWriteChunkRequest',
      (data: {
        requestId: string
        path: string
        uploadId?: string
        offset?: number
        contentBase64?: string
        bytes?: number
      }) => {
        const {
          requestId,
          path: filePath,
          contentBase64 = '',
          bytes = 0,
        } = data ?? {}
        try {
          const resolvedPath = path.resolve(filePath)
          const buffer = Buffer.from(contentBase64, 'base64')
          if (buffer.length !== bytes) {
            throw new Error(
              `Chunk size mismatch: expected ${bytes}, got ${buffer.length}`
            )
          }
          appendFileSync(resolvedPath, buffer)
          this.socket?.emit('fileWriteChunkResult', {
            requestId,
            success: true,
            bytes: buffer.length,
          })
          logInfo(
            '📦',
            'upload chunk',
            `id=${shortId(requestId)} ok offset=${data?.offset ?? '-'} bytes=${buffer.length} path=${filePath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '📦',
            'upload chunk',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileWriteChunkResult', { requestId, error })
        }
      }
    )

    this.socket.on(
      'fileWriteFinishRequest',
      (data: {
        requestId: string
        path: string
        uploadId?: string
        size?: number
        sha256?: string
      }) => {
        const {
          requestId,
          path: filePath,
          size: expectedSize = 0,
          sha256: expectedSha256 = '',
        } = data ?? {}
        try {
          const resolvedPath = path.resolve(filePath)
          const size = statSync(resolvedPath).size
          const sha256 = sha256FileSync(resolvedPath)
          const success =
            size === expectedSize &&
            (!expectedSha256 || sha256 === expectedSha256)
          this.socket?.emit('fileWriteFinishResult', {
            requestId,
            success,
            size,
            sha256,
            ...(success ? {} : { error: 'File transfer verification failed' }),
          })
          logInfo(
            success ? '✅' : '⚠️',
            'upload finish',
            `id=${shortId(requestId)} ${formatResult(success)} size=${size} expected=${expectedSize} path=${filePath}`
          )
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          logWarn(
            '✅',
            'upload finish',
            `id=${shortId(requestId)} failed path=${filePath} error=${oneLine(error, 200)}`
          )
          this.socket?.emit('fileWriteFinishResult', { requestId, error })
        }
      }
    )

    this.socket.on('connect_error', (err: Error) => {
      this.flushAiOutput()
      logWarn('⚠️', 'connection error', err.message)
      this._scheduleReconnect()
    })

    this.socket.on('disconnect', (reason: string) => {
      this.flushAiOutput()
      logWarn('🔴', 'offline', reason)
      this._stopPing()
      this._scheduleReconnect()
    })
  }

  private _startPing(): void {
    this._stopPing()
    // 发送首次心跳（含系统信息）
    this.socket?.emit('ping', { systemInfo: getWorkspaceHostSystemInfo() })
    this.pingTimer = setInterval(() => {
      this.socket?.emit('ping', { systemInfo: getWorkspaceHostSystemInfo() })
    }, 30_000)

    // 额外每 60s 发送一次完整的 systemInfoReport（确保服务端数据新鲜）
    this.socket?.emit('systemInfoReport', {
      systemInfo: getWorkspaceHostSystemInfo(),
    })
    this.systemInfoTimer = setInterval(() => {
      this.socket?.emit('systemInfoReport', {
        systemInfo: getWorkspaceHostSystemInfo(),
      })
    }, 60_000)
  }

  private _stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    if (this.systemInfoTimer !== null) {
      clearInterval(this.systemInfoTimer)
      this.systemInfoTimer = null
    }
  }

  private _scheduleReconnect(): void {
    if (this.stopped) return
    if (this.reconnectTimer !== null) return
    logInfo('🔁', 'reconnect scheduled', 'in=5s')
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this._connect()
    }, 5_000)
  }

  stop(): void {
    this.flushAiOutput()
    this.stopped = true
    this._stopPing()
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.socket) {
      this.socket.disconnect()
      this.socket = null
    }
    logInfo('🛑', 'stopped')
  }

  private writeAiOutput(name: string, msg: ProgressMessage): void {
    const key = `${name}:${msg.source}:${msg.level}`
    const content = msg.content ?? ''
    if (!content) return
    if (!this.aiOutputOpen || this.aiOutputKey !== key) {
      this.flushAiOutput()
      process.stdout.write(
        formatLog('💬', 'ai output', `${name}/${msg.source}/${msg.level}: `)
      )
      this.aiOutputOpen = true
      this.aiOutputKey = key
    }
    process.stdout.write(content.replace(/\r?\n/g, '\\n'))
  }

  private writeAiOperation(
    name: string,
    event: NonNullable<ProgressMessage['stageEvent']>
  ): void {
    const type = progressTypeFromToolKind(event.kind)
    const detail = event.path || event.command || event.title || '-'
    const key = `${name}:${type}:${detail}`
    const label = this.aiOperationLog.get(key) ?? `日志${++this.aiOperationSeq}`
    this.aiOperationLog.set(key, label)
    this.flushAiOutput()
    logInfo(
      '🧩',
      'ai operation',
      `${name}/${label}: type=${type} status=${event.type}${event.success === false ? ' failed' : ''} detail="${oneLine(detail, 120)}"`
    )
    if (event.type === 'end') this.aiOperationLog.delete(key)
  }

  private flushAiOutput(): void {
    if (!this.aiOutputOpen) return
    process.stdout.write('\n')
    this.aiOutputOpen = false
    this.aiOutputKey = ''
  }
}

// ─── Standalone entry (for interactive menu) ────────────────────────────────

function getWorkspaceHostSystemInfo() {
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
  const cpus = os.cpus()
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  return {
    osPlatform: process.platform,
    osArch: process.arch,
    osRelease: os.release(),
    hostname: os.hostname(),
    cpuModel: cpus[0]?.model ?? 'unknown',
    cpuCount: cpus.length,
    memoryTotal: totalMem,
    memoryUsed: totalMem - freeMem,
    diskTotal,
    diskUsed,
  }
}

export function performConnect(url: string, token?: string): void {
  const client = new WorkspaceHostCli(url, token)
  client.start()

  const shutdown = () => {
    client.stop()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  process.stdin.resume()
}

// ─── Commander Registration ───────────────────────────────────────────────────

export function registerWorkspaceHostCommand(program: Command): void {
  program
    .command('connect <url>')
    .description(
      'Connect as a workspace host. e.g. clawgoal connect http://host/api/websocket/workspaceHost/<token>'
    )
    .option(
      '--list-ai-executors',
      'Print discovered local AI executors and exit'
    )
    .action(
      async (
        url: string,
        opts: { listAiExecutors?: boolean },
        cmd: Command
      ) => {
        // --list-ai-executors: just print discovered executors and exit
        if (opts.listAiExecutors) {
          const aiExecutors = await discoverAiExecutors()
          if (aiExecutors.length === 0) {
            console.log('No AI executors found.')
          } else {
            console.log('Discovered AI executors:')
            for (const c of aiExecutors) {
              console.log(`  ${c.name.padEnd(18)} ${c.title}`)
            }
          }
          process.exit(0)
        }

        const token: string = cmd.parent?.opts()?.token ?? ''
        const parsed = parseWorkspaceHostConnectUrl(url, token)
        if (!token) {
          if (parsed.token) {
            performConnect(url, parsed.token)
            return
          }
          console.error(
            'Error: token is required. e.g. clawgoal connect <url>/<token>'
          )
          process.exit(1)
        }
        performConnect(url, parsed.token)
      }
    )
}
