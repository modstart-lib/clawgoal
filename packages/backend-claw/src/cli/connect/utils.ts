/**
 * 工具函数 — AI 执行器体系中的跨平台检测、日志级别解析、模型检测
 */

import { execFile } from 'child_process'
import { promisify } from 'util'
import type { AiExecutorModelInfo, ProgressMessage } from './types.js'

const execFileAsync = promisify(execFile)

// ─── 进程 / 命令检测 ───────────────────────────────────────────────────────────

/** 检测命令是否存在于 PATH 中 */
export async function commandExists(cmd: string): Promise<boolean> {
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
    const r2 = await execFileAsync('sh', ['-c', `command -v ${cmd}`], {
      timeout: 3000,
    })
    if ((r2.stdout?.trim().length ?? 0) > 0) return true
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
    await execFileAsync('bash', ['-l', '-c', shellCmd], { timeout: 5000 })
    return true
  } catch {
    /* ignore */
  }
  try {
    await execFileAsync('sh', ['-c', shellCmd], { timeout: 5000 })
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
