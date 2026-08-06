/**
 * ACP Stdio 执行器
 *
 * 包含两层：
 *   1. AcpStdioConnector — 底层 stdio 管道协议实现
 *   2. AcpStdioExecutor  — 上层执行器封装
 *
 * 流程：connect() → newSession() → sendPrompt() → disconnect()
 */

import { spawn, type ChildProcess } from 'child_process'
import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'
import { Readable, Writable } from 'stream'
import type pino from 'pino'
import { config } from '../../../../../backend/src/config/index.js'
import {
  ClientSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  type SessionNotification,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type ReadTextFileRequest,
  type ReadTextFileResponse,
  type WriteTextFileRequest,
  type WriteTextFileResponse,
  type CreateTerminalRequest,
  type CreateTerminalResponse,
  type TerminalOutputRequest,
  type TerminalOutputResponse,
  type WaitForTerminalExitRequest,
  type WaitForTerminalExitResponse,
  type KillTerminalRequest,
  type KillTerminalResponse,
  type ReleaseTerminalRequest,
  type ReleaseTerminalResponse,
} from '@agentclientprotocol/sdk'
import { createNamedLogger } from '../../../../../backend/src/utils/logger.js'
import { AbstractWorkspaceHostExecutor } from '../executor.js'
import { buildCommandEnv, commandExists, resolveCommandPath } from '../utils.js'
import type { AcpJsonRpcPacket, RunExecutorOptions } from '../types.js'

const logger = createNamedLogger('connect')

// ─── ACP Stdio 后端配置 ───────────────────────────────────────────────────────

export interface AcpBackendDef {
  name: string
  title: string
  detectCmd: string
  acpCmd: string
  acpArgs: string[]
}

// ─── ACP Stdio 协议层 ─────────────────────────────────────────────────────────

/** 剥离 ANSI/VT 转义序列 */
function stripAnsi(str: string): string {
  return str.replace(
    // eslint-disable-next-line no-control-regex
    /\x1b(?:\[[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g,
    ''
  )
}

function normalizeJsonRpcLogMessage(message: unknown): {
  message: unknown
  truncated?: boolean
} {
  return { message }
}

function normalizeObject(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, any>
}

function shouldTrySessionResume(initializeResult: unknown): boolean {
  const root = normalizeObject(initializeResult)
  const agentCapabilities = normalizeObject(root.agentCapabilities)
  const capabilities = normalizeObject(root.capabilities)
  const sessionCapabilities = normalizeObject(
    agentCapabilities.sessionCapabilities
  )
  const legacySessionCapabilities = normalizeObject(root.sessionCapabilities)
  const nestedSessionCapabilities = normalizeObject(capabilities.session)
  return (
    root.resumeSession === true ||
    root.sessionResume === true ||
    agentCapabilities.resumeSession === true ||
    sessionCapabilities.resume === true ||
    sessionCapabilities.resumeSession === true ||
    legacySessionCapabilities.resume === true ||
    legacySessionCapabilities.resumeSession === true ||
    nestedSessionCapabilities.resume === true ||
    nestedSessionCapabilities.resumeSession === true ||
    Boolean(sessionCapabilities.resume) ||
    Boolean(legacySessionCapabilities.resume) ||
    Boolean(nestedSessionCapabilities.resume)
  )
}

function normalizeSessionResult(
  raw: unknown,
  fallbackSessionId: string
): { sessionId: string; models?: any } {
  const item = normalizeObject(raw)
  return {
    sessionId:
      typeof item.sessionId === 'string' && item.sessionId.trim()
        ? item.sessionId.trim()
        : fallbackSessionId,
    models: item.models,
  }
}

export type AcpUpdateCallback = (text: string) => void

export interface AcpStageEvent {
  type: 'start' | 'end'
  kind?: 'read' | 'edit' | 'run' | string
  title: string
  path?: string
  command?: string
  success?: boolean
}

export type AcpStageEventCallback = (evt: AcpStageEvent) => void
export type AcpThinkCallback = (text: string) => void
export type AcpJsonRpcPacketCallback = (packet: AcpJsonRpcPacket) => void

export interface AcpSpawnOptions {
  cmd: string
  args: string[]
  cwd: string
  env?: Record<string, string>
}

type ManagedTerminal = {
  process: ChildProcess
  outputChunks: Buffer[]
  exitCode: number | null
  signal: string | null
  resolve: (resp: WaitForTerminalExitResponse) => void
}

export class AcpStdioConnector {
  private child: ChildProcess | null = null
  private connection: ClientSideConnection | null = null
  private initializeResult: unknown = null
  private sessionId: string | null = null
  private cwd = process.cwd()
  private accumulatedText = ''
  private onUpdate: AcpUpdateCallback | null = null
  private terminals = new Map<string, ManagedTerminal>()
  private _thinkCharTotal = 0
  private _thinkTail = ''
  private _jsonRpcPacketCount = 0
  static MAX_THINK_CHARS = 20_000

  onStageEvent: AcpStageEventCallback | null = null
  onThink: AcpThinkCallback | null = null
  onTerminalOutput: AcpUpdateCallback | null = null
  onJsonRpcPacket: AcpJsonRpcPacketCallback | null = null
  onModelDetected: ((modelId: string, modelName?: string) => void) | null = null
  /** 权限请求回调：返回选中的 optionId；为 null 时自动批准 */
  onPermissionRequest:
    | ((params: RequestPermissionRequest) => Promise<RequestPermissionResponse>)
    | null = null
  agentLogger: pino.Logger | null = null

  async connect(opts: AcpSpawnOptions): Promise<void> {
    this.cwd = opts.cwd
    const env = buildCommandEnv(opts.env)

    let finalCmd: string
    let finalArgs: string[]

    if (process.platform === 'win32') {
      finalCmd = opts.cmd
      finalArgs = opts.args
    } else {
      // 将命令解析为绝对路径，避免 bash -l 重置 PATH 后找不到已安装工具
      const resolvedCmd = (await resolveCommandPath(opts.cmd)) ?? opts.cmd
      finalCmd = 'bash'
      finalArgs = ['-l', '-c', `exec ${resolvedCmd} "$@"`, '--', ...opts.args]
    }

    const child = spawn(finalCmd, finalArgs, {
      cwd: opts.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    })

    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', (err) => {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(
            new Error(
              `'${opts.cmd}' ${config.lang !== 'en-US' ? '命令未找到，请先安装该工具。' : 'command not found, please install the tool first.'}`
            )
          )
        } else {
          reject(err)
        }
      })
    })

    let stderrTail = ''
    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString()
      stderrTail = (stderrTail + text).slice(-4000)
      const msg = `[ACP ${opts.cmd}] ${text.trimEnd()}`
      logger.warn(msg)
      this.agentLogger?.warn(msg)
    })

    const input = Writable.toWeb(child.stdin!)
    const output = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>
    const stream = this._tapJsonRpcStream(ndJsonStream(input, output))

    const connection = new ClientSideConnection(
      () => ({
        sessionUpdate: async (params: SessionNotification) => {
          this._handleSessionUpdate(params)
        },
        requestPermission: async (
          params: RequestPermissionRequest
        ): Promise<RequestPermissionResponse> => {
          if (this.onPermissionRequest) {
            return this.onPermissionRequest(params)
          }
          const allowOpt =
            params.options.find((o) => o.kind === 'allow_once') ??
            params.options[0]
          return {
            outcome: {
              outcome: 'selected' as const,
              optionId: allowOpt?.optionId ?? 'allow_once',
            },
          }
        },
        readTextFile: async (
          params: ReadTextFileRequest
        ): Promise<ReadTextFileResponse> => {
          const readTitle = `${config.lang !== 'en-US' ? '读取文件' : 'Read file'} ${params.path}`
          this.onStageEvent?.({
            type: 'start',
            kind: 'read',
            title: readTitle,
            path: params.path,
          })
          try {
            let content = await fs.readFile(params.path, 'utf-8')
            if (
              typeof params.line === 'number' &&
              typeof params.limit === 'number'
            ) {
              content = content
                .split('\n')
                .slice(params.line - 1, params.line - 1 + params.limit)
                .join('\n')
            }
            this.onStageEvent?.({
              type: 'end',
              kind: 'read',
              title: readTitle,
              path: params.path,
              success: true,
            })
            return { content }
          } catch (err) {
            this.onStageEvent?.({
              type: 'end',
              kind: 'read',
              title: readTitle,
              path: params.path,
              success: false,
            })
            throw err
          }
        },
        writeTextFile: async (
          params: WriteTextFileRequest
        ): Promise<WriteTextFileResponse> => {
          const writeTitle = `${config.lang !== 'en-US' ? '写入文件' : 'Write file'} ${params.path}`
          this.onStageEvent?.({
            type: 'start',
            kind: 'edit',
            title: writeTitle,
            path: params.path,
          })
          try {
            await fs.mkdir(path.dirname(params.path), { recursive: true })
            await fs.writeFile(params.path, params.content, 'utf-8')
            this.onStageEvent?.({
              type: 'end',
              kind: 'edit',
              title: writeTitle,
              path: params.path,
              success: true,
            })
            return {}
          } catch (err) {
            this.onStageEvent?.({
              type: 'end',
              kind: 'edit',
              title: writeTitle,
              path: params.path,
              success: false,
            })
            throw err
          }
        },
        createTerminal: async (
          params: CreateTerminalRequest
        ): Promise<CreateTerminalResponse> => {
          return this._createTerminal(params)
        },
        terminalOutput: async (
          params: TerminalOutputRequest
        ): Promise<TerminalOutputResponse> => {
          return this._terminalOutput(params)
        },
        waitForTerminalExit: async (
          params: WaitForTerminalExitRequest
        ): Promise<WaitForTerminalExitResponse> => {
          return this._waitForTerminalExit(params)
        },
        killTerminal: async (
          params: KillTerminalRequest
        ): Promise<KillTerminalResponse> => {
          return this._killTerminal(params)
        },
        releaseTerminal: async (
          params: ReleaseTerminalRequest
        ): Promise<ReleaseTerminalResponse> => {
          return this._releaseTerminal(params)
        },
      }),
      stream
    )

    let removeCloseListener = () => {}
    const closeDuringInit = new Promise<never>((_, reject) => {
      const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
        const reason =
          stderrTail.trim() ||
          `ACP process exited before initialization (code=${code ?? '-'} signal=${signal ?? '-'})`
        reject(new Error(reason))
      }
      child.once('close', onClose)
      removeCloseListener = () => child.removeListener('close', onClose)
    })

    try {
      this.initializeResult = await Promise.race([
        connection.initialize({
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
            terminal: true,
          },
        }),
        closeDuringInit,
      ])
    } finally {
      removeCloseListener()
    }

    this.child = child
    this.connection = connection
  }

  private _tapJsonRpcStream(stream: {
    readable: ReadableStream<any>
    writable: WritableStream<any>
  }): { readable: ReadableStream<any>; writable: WritableStream<any> } {
    const readable = stream.readable.pipeThrough(
      new TransformStream<any, any>({
        transform: (message, controller) => {
          this._emitJsonRpcPacket('agentToClient', message)
          controller.enqueue(message)
        },
      })
    )
    const writer = stream.writable.getWriter()
    const writable = new WritableStream<any>({
      write: async (message) => {
        this._emitJsonRpcPacket('clientToAgent', message)
        await writer.write(message)
      },
      close: async () => {
        await writer.close()
      },
      abort: async (reason) => {
        await writer.abort(reason)
      },
    })
    return { readable, writable }
  }

  private _emitJsonRpcPacket(
    direction: AcpJsonRpcPacket['direction'],
    message: unknown
  ): void {
    if (!this.onJsonRpcPacket) return
    this._jsonRpcPacketCount += 1
    const normalized = normalizeJsonRpcLogMessage(message)
    this.onJsonRpcPacket({
      direction,
      message: normalized.message,
      truncated: normalized.truncated,
    })
  }

  private _handleSessionUpdate(params: SessionNotification): void {
    const update = params.update
    if (!('sessionUpdate' in update)) return

    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        if (update.content?.type === 'text') {
          const text = stripAnsi(update.content.text)
          this.accumulatedText += text
          this.onUpdate?.(text)
        }
        break
      }
      case 'agent_thought_chunk': {
        if (update.content?.type === 'text') {
          const text = stripAnsi(update.content.text)
          this._thinkCharTotal += text.length
          this._thinkTail = (this._thinkTail + text).slice(-200)
          if (this._thinkCharTotal >= AcpStdioConnector.MAX_THINK_CHARS) {
            logger.warn(
              `[ACP think-watchdog] think output exceeded ${AcpStdioConnector.MAX_THINK_CHARS} chars — killing stuck process`
            )
            this.agentLogger?.warn(
              `[ACP think-watchdog] think output exceeded ${AcpStdioConnector.MAX_THINK_CHARS} chars — killing stuck process`
            )
            void this.disconnect()
            return
          }
          this.onThink?.(text)
        }
        break
      }
      case 'tool_call':
      case 'tool_call_update': {
        // ACP tool_call/sessionUpdate is forwarded as raw JSON-RPC 2.0.
        // Client/server derive operation summaries from the standard packet,
        // avoiding locale-dependent title parsing.
        break
      }
    }
  }

  private async _createTerminal(
    params: CreateTerminalRequest
  ): Promise<CreateTerminalResponse> {
    const terminalId = `term-${randomUUID()}`
    const env: NodeJS.ProcessEnv = buildCommandEnv()
    for (const e of params.env ?? []) env[e.name] = e.value
    const cwd = params.cwd || this.cwd || process.cwd()
    const title = [params.command, ...(params.args ?? [])].join(' ')
    this.onStageEvent?.({
      type: 'start',
      kind: 'run',
      title,
      command: title,
    })
    const proc = spawn(params.command, params.args ?? [], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const terminal: ManagedTerminal = {
      process: proc,
      outputChunks: [],
      exitCode: null,
      signal: null,
      resolve: () => {},
    }
    const exitPromise = new Promise<WaitForTerminalExitResponse>((resolve) => {
      terminal.resolve = resolve
    })
    const onData = (chunk: Buffer) => {
      terminal.outputChunks.push(chunk)
      const text = stripAnsi(chunk.toString('utf-8'))
      if (text.trim()) this.onTerminalOutput?.(text)
    }
    proc.stdout?.on('data', onData)
    proc.stderr?.on('data', onData)
    proc.once('error', (err) => {
      terminal.exitCode = -1
      terminal.signal = null
      terminal.outputChunks.push(Buffer.from(String(err.message)))
      this.onTerminalOutput?.(String(err.message))
      this.onStageEvent?.({
        type: 'end',
        kind: 'run',
        title,
        command: title,
        success: false,
      })
      terminal.resolve({ exitCode: -1 })
    })
    proc.once('close', (code, signal) => {
      terminal.exitCode = code
      terminal.signal = signal
      this.onStageEvent?.({
        type: 'end',
        kind: 'run',
        title,
        command: title,
        success: (code ?? -1) === 0,
      })
      terminal.resolve({ exitCode: code ?? -1, signal: signal ?? undefined })
    })
    ;(terminal as any)['_exitPromise'] = exitPromise
    this.terminals.set(terminalId, terminal)
    await new Promise<void>((r) => setImmediate(r))
    return { terminalId }
  }

  private async _terminalOutput(
    params: TerminalOutputRequest
  ): Promise<TerminalOutputResponse> {
    const terminal = this.terminals.get(params.terminalId)
    if (!terminal) return { output: '', truncated: false }
    const output = Buffer.concat(terminal.outputChunks).toString('utf-8')
    terminal.outputChunks = []
    return { output: output.slice(-65536), truncated: false }
  }

  private async _waitForTerminalExit(
    params: WaitForTerminalExitRequest
  ): Promise<WaitForTerminalExitResponse> {
    const terminal = this.terminals.get(params.terminalId)
    if (!terminal) return { exitCode: -1 }
    return (terminal as any)[
      '_exitPromise'
    ] as Promise<WaitForTerminalExitResponse>
  }

  private async _killTerminal(
    params: KillTerminalRequest
  ): Promise<KillTerminalResponse> {
    const terminal = this.terminals.get(params.terminalId)
    if (terminal && !terminal.process.killed) terminal.process.kill('SIGTERM')
    return {}
  }

  private async _releaseTerminal(
    params: ReleaseTerminalRequest
  ): Promise<ReleaseTerminalResponse> {
    const terminal = this.terminals.get(params.terminalId)
    if (terminal) {
      if (!terminal.process.killed) terminal.process.kill('SIGTERM')
      this.terminals.delete(params.terminalId)
    }
    return {}
  }

  async newSession(cwd: string, resumeSessionId?: string): Promise<string> {
    if (!this.connection)
      throw new Error(
        config.lang !== 'en-US'
          ? 'ACP 连接未建立，请先调用 connect()'
          : 'ACP connection not established, call connect() first'
      )
    if (resumeSessionId) {
      const resumed = await this.resumeSession(cwd, resumeSessionId)
      if (resumed) return resumed
    }

    const resp = await this.connection.newSession({
      cwd,
      mcpServers: [],
    } as any)
    this.sessionId = resp.sessionId
    this.emitModelDetected(resp)
    return resp.sessionId
  }

  private async resumeSession(
    cwd: string,
    sessionId: string
  ): Promise<string | null> {
    if (!this.connection) return null
    const methods = shouldTrySessionResume(this.initializeResult)
      ? ['resume', 'load']
      : ['load', 'resume']
    for (const method of methods) {
      try {
        const resp =
          method === 'resume'
            ? await this.connection.unstable_resumeSession({
                sessionId,
                cwd,
                mcpServers: [],
              } as any)
            : await this.connection.loadSession({
                sessionId,
                cwd,
                mcpServers: [],
              } as any)
        const session = normalizeSessionResult(resp, sessionId)
        this.sessionId = session.sessionId
        this.emitModelDetected(session)
        return session.sessionId
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        logger.warn(
          `[ACP] ${method === 'resume' ? 'session/resume' : 'session/load'} failed: sessionId=${sessionId} message=${msg}`
        )
      }
    }
    return null
  }

  private emitModelDetected(resp: { models?: any } | undefined | null): void {
    const models = resp?.models
    if (!models?.currentModelId) return
    const modelInfo = models.availableModels?.find(
      (m: any) => m.modelId === models.currentModelId
    )
    this.onModelDetected?.(models.currentModelId, modelInfo?.name)
  }

  async sendPrompt(
    prompt: string,
    onUpdate?: AcpUpdateCallback
  ): Promise<string> {
    if (!this.connection || !this.sessionId)
      throw new Error(
        config.lang !== 'en-US'
          ? '没有活跃的 ACP 会话'
          : 'No active ACP session'
      )
    this.onUpdate = onUpdate ?? null
    this.accumulatedText = ''
    this._thinkCharTotal = 0
    this._thinkTail = ''
    try {
      await this.connection.prompt({
        sessionId: this.sessionId,
        prompt: [{ type: 'text', text: prompt }],
      })
    } finally {
      this.onUpdate = null
    }
    return this.accumulatedText
  }

  async disconnect(): Promise<void> {
    for (const terminal of this.terminals.values()) {
      if (!terminal.process.killed) terminal.process.kill('SIGTERM')
    }
    this.terminals.clear()
    if (this.child && !this.child.killed) this.child.kill('SIGTERM')
    this.child = null
    this.connection = null
    this.sessionId = null
    this.accumulatedText = ''
  }

  get isConnected(): boolean {
    return this.child !== null && !this.child.killed
  }
}

// ─── ACP Stdio 执行器层 ───────────────────────────────────────────────────────

export class AcpStdioExecutor extends AbstractWorkspaceHostExecutor {
  readonly name: string
  readonly title: string
  private backend: AcpBackendDef

  constructor(backend: AcpBackendDef) {
    super()
    this.backend = backend
    this.name = backend.name
    this.title = backend.title
  }

  async isAvailable(): Promise<boolean> {
    return commandExists(this.backend.detectCmd)
  }

  override async run(opts: RunExecutorOptions): Promise<string> {
    const {
      prompt,
      cwd = process.cwd(),
      sessionContinueId,
      model,
      onProgress,
      agentLogger,
    } = opts
    const conn = new AcpStdioConnector()
    if (agentLogger) conn.agentLogger = agentLogger

    conn.onStageEvent = (evt) => {
      onProgress?.({
        level: evt.type === 'end' && evt.success === false ? 'error' : 'info',
        source: 'stdout',
        content: evt.title,
        stageEvent: evt,
      })
    }
    conn.onThink = (text) => {
      onProgress?.({
        level: 'info',
        source: 'stdout',
        content: text,
        contentType: 'think',
      })
    }
    conn.onTerminalOutput = (text) => {
      onProgress?.({
        level: 'info',
        source: 'stdout',
        content: text,
      })
    }
    conn.onJsonRpcPacket = (packet) => {
      onProgress?.({
        level: 'info',
        source: 'stdout',
        content: JSON.stringify(packet),
        contentType: 'acpJsonRpc',
        acpJsonRpc: packet,
      })
    }
    conn.onModelDetected = (modelId, modelName) => {
      onProgress?.({
        level: 'info',
        source: 'stdout',
        content: modelName ?? modelId,
        contentType: 'model',
      })
    }
    if (opts.onAsk) {
      conn.onPermissionRequest = async (
        params: RequestPermissionRequest
      ): Promise<RequestPermissionResponse> => {
        const askId = `extask-${randomUUID()}`
        // 从 toolCall content 提取问题文本（ACP 语义描述），无则用通用文案
        const toolContent = normalizeObject(params.toolCall)['content'] as
          | Array<{ type?: string; text?: string }>
          | undefined
        const question =
          toolContent
            ?.filter((c) => c?.type === 'text' && c?.text)
            .map((c) => c.text)
            .join('\n')
            .trim() || '是否允许执行此操作？'
        const options = (params.options ?? []).map((o) => ({
          optionId: o.optionId,
          label: o.name || o.optionId,
        }))
        const optionId = await opts.onAsk!({
          askId,
          question,
          options,
        })
        return {
          outcome: { outcome: 'selected' as const, optionId },
        }
      }
    }

    try {
      await conn.connect({
        cmd: this.backend.acpCmd,
        args: this.backend.acpArgs,
        cwd,
      })

      const aiExecutorSessionId = await conn.newSession(cwd, sessionContinueId)
      opts.onSession?.(aiExecutorSessionId)

      if (model)
        onProgress?.({
          level: 'info',
          source: 'stdout',
          content: model,
          contentType: 'model',
        })
      onProgress?.({
        level: 'info',
        source: 'stdout',
        content: prompt,
        contentType: 'prompt',
      })

      const result = await conn.sendPrompt(prompt)
      return result
    } finally {
      await conn.disconnect()
    }
  }
}
