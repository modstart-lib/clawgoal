import path from 'path'
import type pino from 'pino'
import { config } from '../../../backend/src/config/index.js'
import {
  createCachedFileLogger,
  releaseCachedFileLogger,
} from '../../../backend/src/utils/logger.js'
import { writeSessionLogEvent } from '../storage/store/sessionLogWriter.js'

function makeKey(id: string | number, sessionId: string): string {
  return `agent:${id}:${sessionId}`
}

// 记录本模块创建的 key，用于 releaseAllAgentLoggers 精确回收
const _agentKeys = new Set<string>()

// Pino log level strings that we intercept to write to session JSON Lines
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const

/**
 * 获取 agent 专属 logger。
 * 日志写入 logs/session/<sessionId>.log（Pino 格式），
 * 同时自动写入 logs/session/<sessionId>.jsonl（JSON Lines 格式 type:log）。
 * 控制台输出复用共享 prettyStream。
 * 30分钟无请求则由共享缓存自动关闭文件流并回收。
 */
export function getAgentLogger(
  _agent: string,
  id: string | number,
  sessionId: string
) {
  const key = makeKey(id, sessionId)
  const filePath = path.join(config.logPath, 'session', `${sessionId}.log`)
  _agentKeys.add(key)
  const pinoLogger = createCachedFileLogger(key, filePath)

  const sessionIdNum = parseInt(sessionId, 10)
  if (!Number.isFinite(sessionIdNum) || sessionIdNum <= 0) return pinoLogger

  // Proxy to also write type:'log' to the session JSON Lines file
  return new Proxy(pinoLogger, {
    get(target, prop: string | symbol) {
      if ((LOG_LEVELS as readonly string[]).includes(prop as string)) {
        return (...args: any[]) => {
          // Forward to original Pino logger
          ;(target as any)[prop](...args)
          // Also write to session JSON Lines
          const msg =
            typeof args[args.length - 1] === 'string'
              ? args[args.length - 1]
              : ''
          const data =
            args.length > 1 && typeof args[0] === 'object'
              ? (args[0] as Record<string, unknown>)
              : undefined
          writeSessionLogEvent(sessionIdNum, {
            type: 'log',
            ts: new Date().toISOString(),
            level: prop as string,
            msg,
            ...(data ? { data } : {}),
          })
        }
      }
      return (target as any)[prop]
    },
  }) as unknown as pino.Logger
}

/**
 * 手动释放指定 agent 的日志连接。
 */
export function releaseAgentLogger(
  _agent: string,
  id: string | number,
  sessionId: string
): void {
  const key = makeKey(id, sessionId)
  _agentKeys.delete(key)
  releaseCachedFileLogger(key)
}

/**
 * 释放所有 agent 日志连接（服务关闭时调用）。
 */
export function releaseAllAgentLoggers(): void {
  for (const key of _agentKeys) releaseCachedFileLogger(key)
  _agentKeys.clear()
}
