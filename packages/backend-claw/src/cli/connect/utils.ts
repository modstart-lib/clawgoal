/**
 * 工具函数 — Agent工具体系中的跨平台检测、日志级别解析、模型检测
 */

import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'
import type { AiExecutorModelInfo, ProgressMessage } from './types.js'

const execFileAsync = promisify(execFile)

// ─── 环境继承与命令解析 ────────────────────────────────────────────────────────

/**
 * 常见 CLI 工具安装目录。
 * workspace-host 由 GUI / 后台服务启动时 PATH 可能不完整，
 * 补充这些目录避免找不到已安装的工具（如 opencode）。
 */
const COMMON_BIN_DIRS: string[] = (() => {
  const home = os.homedir()
  const dirs = [
    '/opt/homebrew/bin',
    '/opt/local/bin',
    '/usr/local/bin',
    '/usr/local/sbin',
  ]
  for (const p of [
    '.opencode/bin',
    '.local/bin',
    '.bun/bin',
    '.npm-global/bin',
    '.volta/bin',
    '.cargo/bin',
    '.go/bin',
    'go/bin',
    '.yarn/bin',
  ]) {
    dirs.push(path.join(home, p))
  }
  return dirs.filter((d) => existsSync(d))
})()

/** 构建子进程环境变量：继承当前全部环境变量，并将常见安装目录并入 PATH */
export function buildCommandEnv(
  extra?: Record<string, string>
): Record<string, string> {
  const pathDirs = new Set<string>()
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (dir) pathDirs.add(dir)
  }
  for (const dir of COMMON_BIN_DIRS) pathDirs.add(dir)
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value
  }
  env.PATH = Array.from(pathDirs).join(path.delimiter)
  if (extra) Object.assign(env, extra)
  return env
}

/**
 * 在增强 PATH（含常见安装目录）中解析命令的绝对路径；找不到返回 null。
 * 已是绝对路径时直接校验存在性。
 */
export async function resolveCommandPath(cmd: string): Promise<string | null> {
  if (!cmd) return null
  if (path.isAbsolute(cmd)) {
    return existsSync(cmd) ? cmd : null
  }
  const accessMode =
    process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK
  const dirs = (buildCommandEnv().PATH ?? '').split(path.delimiter)
  for (const dir of dirs) {
    if (!dir) continue
    const candidate = path.join(dir, cmd)
    try {
      await fs.access(candidate, accessMode)
      return candidate
    } catch {
      /* try next */
    }
  }
  return null
}

// ─── 进程 / 命令检测 ───────────────────────────────────────────────────────────

/** 检测命令是否存在于增强 PATH（含常见安装目录）中 */
export async function commandExists(cmd: string): Promise<boolean> {
  if (await resolveCommandPath(cmd)) return true
  try {
    const bashResult = await execFileAsync(
      'bash',
      ['-l', '-c', `command -v ${cmd}`],
      { timeout: 3000 }
    )
    if ((bashResult.stdout?.trim().length ?? 0) > 0) return true
  } catch {
    /* ignore */
  }
  try {
    const r = await execFileAsync('which', [cmd], { timeout: 3000 })
    return (r.stdout?.trim().length ?? 0) > 0
  } catch {
    return false
  }
}

/** 执行任意 shell 命令并检测是否成功 */
export async function shellCheck(shellCmd: string): Promise<boolean> {
  try {
    await execFileAsync('bash', ['-l', '-c', shellCmd], {
      timeout: 5000,
      env: buildCommandEnv(),
    })
    return true
  } catch {
    /* ignore */
  }
  try {
    await execFileAsync('sh', ['-c', shellCmd], {
      timeout: 5000,
      env: buildCommandEnv(),
    })
    return true
  } catch {
    return false
  }
}

/** 从输出行文本推断日志级别 */
export function detectLevel(line: string): ProgressMessage['level'] {
  const l = line.toLowerCase()
  if (/\berror\b|fail(ed|ure)?|\bfatal\b|\bexception\b/.test(l)) return 'error'
  if (/\bwarn(ing)?\b/.test(l)) return 'warning'
  if (/\binfo\b|\bsuccess\b|\bdone\b|\bcomplete\b/.test(l)) return 'info'
  return 'log'
}

// ─── 模型检测 ──────────────────────────────────────────────────────────────────

interface ModelDetectConfig {
  cmds: string[]
  parser: (stdout: string) => string[]
}

/** 各工具自报模型的命令配置（opencode models / codex debug models） */
const MODEL_DETECT_CONFIGS: Record<string, ModelDetectConfig> = {
  opencode: {
    cmds: ['opencode models 2>/dev/null'],
    parser: (out) =>
      out
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
  },
  codex: {
    cmds: ['codex debug models 2>/dev/null', 'codex models 2>/dev/null'],
    parser: (out) => {
      try {
        const parsed = JSON.parse(out)
        if (Array.isArray(parsed)) return parsed.filter(Boolean)
      } catch {
        /* line-delimited fallback */
      }
      return out
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    },
  },
}

/**
 * 通用模型检测逻辑
 * 优先级：工具自报 → env 按名 → env 全局 → ["default"]
 */
export async function detectModelsForExecutor(
  name: string
): Promise<AiExecutorModelInfo[]> {
  const config = MODEL_DETECT_CONFIGS[name]
  if (config) {
    for (const cmd of config.cmds) {
      try {
        const { stdout } = await execFileAsync('bash', ['-l', '-c', cmd], {
          timeout: 8000,
          env: buildCommandEnv(),
        })
        const modelNames = config.parser(stdout)
        if (modelNames.length > 0) {
          return modelNames.map((m) => ({ name: m, title: m, enable: true }))
        }
      } catch {
        /* try next */
      }
    }
  }

  const envKey = `AI_EXECUTOR_MODELS_${name.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`
  const envModels = process.env[envKey]
  if (envModels) {
    const names = envModels
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    if (names.length > 0)
      return names.map((m) => ({ name: m, title: m, enable: true }))
  }

  const globalFallback = process.env['AI_EXECUTOR_MODELS_DEFAULT']
  if (globalFallback) {
    const names = globalFallback
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    if (names.length > 0)
      return names.map((m) => ({ name: m, title: m, enable: true }))
  }

  return [{ name: 'default', title: 'default', enable: true }]
}
