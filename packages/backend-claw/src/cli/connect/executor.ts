/**
 * Agent工具基类与通用实现
 *
 * - AbstractWorkspaceHostExecutor — 抽象基类，所有执行器继承
 * - AcpHttpExecutor            — ACP HTTP REST API 执行器
 * - SpawnExecutor              — 非 ACP CLI 工具 spawn 执行器基类
 */

import { spawn } from 'child_process'
import type {
  AiExecutorInfo,
  AiExecutorModelInfo,
  ProgressMessage,
  RunExecutorOptions,
} from './types.js'
import {
  buildCommandEnv,
  commandExists,
  detectLevel,
  detectModelsForExecutor,
  resolveCommandPath,
} from './utils.js'
import * as acp from './acp.js'

export abstract class AbstractWorkspaceHostExecutor {
  /** 当前操作系统平台 */
  static readonly os: NodeJS.Platform = process.platform
  /** 当前 CPU 架构 */
  static readonly arch: string = process.arch

  // ── 实例平台便捷访问 ─────────────────────────────────────────────────────────
  get os(): NodeJS.Platform {
    return AbstractWorkspaceHostExecutor.os
  }
  get arch(): string {
    return AbstractWorkspaceHostExecutor.arch
  }
  get isMac(): boolean {
    return this.os === 'darwin'
  }
  get isWindows(): boolean {
    return this.os === 'win32'
  }
  get isLinux(): boolean {
    return this.os === 'linux'
  }

  // ── 子类必须实现 ─────────────────────────────────────────────────────────────
  abstract readonly name: string
  abstract readonly title: string
  abstract isAvailable(): Promise<boolean>
  abstract run(opts: RunExecutorOptions): Promise<string>

  // ── 通用能力 ─────────────────────────────────────────────────────────────────
  async detectModels(): Promise<AiExecutorModelInfo[]> {
    return detectModelsForExecutor(this.name)
  }

  async toInfo(): Promise<AiExecutorInfo> {
    return {
      name: this.name,
      title: this.title,
      status: 'online',
      models: await this.detectModels(),
    }
  }
}

// ─── ACP HTTP REST API 执行器 ──────────────────────────────────────────────────

export class AcpHttpExecutor extends AbstractWorkspaceHostExecutor {
  readonly name: string
  readonly title: string

  constructor(
    private agentName: string,
    description?: string,
    private baseUrl: string = process.env['ACP_BASE_URL'] ??
      acp.DEFAULT_BASE_URL
  ) {
    super()
    this.name = `acp:${agentName}`
    this.title = `ACP: ${description ?? agentName}`
  }

  async isAvailable(): Promise<boolean> {
    return acp.detect(this.baseUrl)
  }

  override async run(opts: RunExecutorOptions): Promise<string> {
    const { prompt, onProgress, acpBaseUrl } = opts
    const baseUrl = acpBaseUrl ?? this.baseUrl

    return acp.run(
      baseUrl,
      this.agentName,
      prompt,
      onProgress
        ? (chunk) =>
            onProgress({
              level: detectLevel(chunk),
              source: 'stdout',
              content: chunk.slice(0, 500),
            })
        : undefined
    )
  }
}

// ─── Spawn CLI 执行器基类 ──────────────────────────────────────────────────────

export interface SpawnExecutorConfig {
  name: string
  title: string
  cmd: string
  buildArgs: (opts: { prompt: string; model?: string }) => string[]
  isAvailable?: () => Promise<boolean>
}

export class SpawnExecutor extends AbstractWorkspaceHostExecutor {
  readonly name: string
  readonly title: string
  protected config: SpawnExecutorConfig

  constructor(config: SpawnExecutorConfig) {
    super()
    this.config = config
    this.name = config.name
    this.title = config.title
  }

  async isAvailable(): Promise<boolean> {
    if (this.config.isAvailable) return this.config.isAvailable()
    return commandExists(this.config.cmd)
  }

  override async run(opts: RunExecutorOptions): Promise<string> {
    const { prompt, cwd = process.cwd(), model, onProgress } = opts
    // 解析为绝对路径并注入完整环境，避免 PATH 不完整导致命令找不到
    const cmd = (await resolveCommandPath(this.config.cmd)) ?? this.config.cmd
    const args = this.config.buildArgs({ prompt, model })

    return new Promise<string>((resolve, reject) => {
      const chunks: string[] = []
      const proc = spawn(cmd, args, {
        cwd,
        env: buildCommandEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      const onData = (source: ProgressMessage['source']) => (data: Buffer) => {
        const text = data.toString()
        chunks.push(text)
        for (const line of text.split(/\r?\n/)) {
          if (!line) continue
          onProgress?.({ level: detectLevel(line), source, content: line })
        }
      }

      proc.stdout?.on('data', onData('stdout'))
      proc.stderr?.on('data', onData('stderr'))

      proc.on('close', (code) => {
        const output = chunks.join('')
        if (code === 0) resolve(output)
        else
          reject(
            new Error(`${cmd} exited with code ${code}:\n${output.slice(-500)}`)
          )
      })
      proc.on('error', (err) => reject(err))
    })
  }
}
