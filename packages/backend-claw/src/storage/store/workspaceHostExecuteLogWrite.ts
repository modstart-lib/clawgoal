/**
 * workspaceHostExecuteLogWrite — 执行日志文件写入器
 *
 * 负责：
 * - 在 DB 中创建/更新执行日志记录
 * - 将 JSONRPC 通信数据包逐行写入 logs/workflow/[logId].log
 *
 * 日志文件格式：每行一个 JSON 对象，格式为：
 *   {"direction":"clientToAgent","message":{...},"ts":"2025-01-01T00:00:00.000Z"}
 *   {"direction":"agentToClient","message":{...},"ts":"2025-01-01T00:00:00.000Z"}
 *
 * 其中 message 为原始的 JSONRPC 2.0 通信数据包。
 */

import {
  appendFileSync,
  mkdirSync,
  existsSync,
  readFileSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { clawDb } from './index.js'
import type {
  AddWorkspaceHostExecuteLogInput,
  UpdateWorkspaceHostExecuteLogInput,
  WorkspaceHostExecuteLogRow,
} from './workspaceHostExecuteLog.js'

/** 日志文件存储目录，相对于项目根 */
const LOG_DIR = 'logs/workflow'

/** 获取日志文件绝对路径 */
function getLogPath(id: number): string {
  const root = process.env['CLAW_DATA_DIR'] ?? process.cwd()
  return resolve(root, LOG_DIR, `${id}.log`)
}

/** 确保日志目录存在 */
function ensureLogDir(): void {
  const root = process.env['CLAW_DATA_DIR'] ?? process.cwd()
  const dir = resolve(root, LOG_DIR)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
}

/**
 * 创建执行日志记录并返回完整的 row。
 * 同时初始化日志文件（写入一条 start 标记）。
 */
export function createExecuteLog(
  input: AddWorkspaceHostExecuteLogInput
): WorkspaceHostExecuteLogRow {
  ensureLogDir()
  const row = clawDb.insertWorkspaceHostExecuteLog(input)
  // 写入文件起始标记
  appendLogLine(row.id, {
    ts: new Date().toISOString(),
    type: 'session_start',
    aiExecutorName: input.aiExecutorName,
    model: input.model,
    cwd: input.cwd,
    promptLen: input.promptLen,
  })
  return row
}

/**
 * 向日志文件追加一行。
 * 每一行是一个完整的 JSON 对象。
 */
export function appendLogLine(id: number, data: Record<string, unknown>): void {
  try {
    ensureLogDir()
    appendFileSync(getLogPath(id), JSON.stringify(data) + '\n', 'utf-8')
  } catch {
    // 日志写入失败不应影响主流程
  }
}

/**
 * 追加原始 JSONRPC 通信数据包。
 * 按原始格式写入，不做任何美化。
 */
export function appendJsonRpcPacket(
  id: number,
  direction: 'clientToAgent' | 'agentToClient',
  message: unknown
): void {
  appendLogLine(id, {
    direction,
    message,
    ts: new Date().toISOString(),
  })
}

/**
 * 更新执行日志状态（完成/失败）。
 * 同时写入文件结束标记。
 */
export function finishExecuteLog(
  id: number,
  input: UpdateWorkspaceHostExecuteLogInput
): void {
  clawDb.updateWorkspaceHostExecuteLog(id, input)
  appendLogLine(id, {
    ts: new Date().toISOString(),
    type: 'session_end',
    status: input.status,
    resultMsg: input.resultMsg,
    durationMs: input.durationMs,
  })
}

/** 读取日志文件全部内容，按行解析为 JSON 对象数组 */
export function readExecuteLogFile(
  id: number
): Record<string, unknown>[] | null {
  const logPath = getLogPath(id)
  if (!existsSync(logPath)) return null
  try {
    const content = readFileSync(logPath, 'utf-8')
    return content
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>
        } catch {
          return { _raw: line, _parseError: true }
        }
      })
  } catch {
    return null
  }
}

/** 获取日志文件大小（字节） */
export function getExecuteLogFileSize(id: number): number | null {
  const logPath = getLogPath(id)
  if (!existsSync(logPath)) return null
  try {
    return statSync(logPath).size
  } catch {
    return null
  }
}

/** 删除日志文件 */
export function deleteExecuteLogFile(id: number): void {
  const logPath = getLogPath(id)
  if (!existsSync(logPath)) return
  try {
    unlinkSync(logPath)
  } catch {
    // 删除失败不应影响主流程
  }
}
