/**
 * Session log writer — writes all session events as JSON Lines.
 *
 * File: logs/session/<sessionId>.jsonl
 * Each line is a JSON object with a "type" field.
 *
 * This provides a complete, self-contained record of the session's
 * entire lifecycle (messages, tool calls, runtime logs, workflow events).
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { config } from '../../../../backend/src/config/index.js'

// ─── Event type definitions ─────────────────────────────────────────────

export interface SessionLogEventBase {
  ts: string
}

export interface SessionLogSessionStartEvent extends SessionLogEventBase {
  type: 'session_start'
  agentId: number
  userId: number
  tenantId: number
  title?: string
}

export interface SessionLogMessageEvent extends SessionLogEventBase {
  type: 'message'
  role: 'user' | 'assistant'
  msgId: number
  content?: Record<string, unknown>
  text?: string
}

export interface SessionLogToolStartEvent extends SessionLogEventBase {
  type: 'tool_start'
  toolCallId: string
  toolName: string
  title: string
  params?: Record<string, unknown>
}

export interface SessionLogToolEndEvent extends SessionLogEventBase {
  type: 'tool_end'
  toolCallId: string
  toolName: string
  success: boolean
  durationMs: number
  result?: string
}

export interface SessionLogToolProgressEvent extends SessionLogEventBase {
  type: 'tool_progress'
  toolCallId: string
  stepTitle: string
  stepStatus: string
  stepContent: string
}

export interface SessionLogRuntimeEvent extends SessionLogEventBase {
  type: 'log'
  level: string
  msg: string
  data?: Record<string, unknown>
}

export interface SessionLogWorkflowEvent extends SessionLogEventBase {
  type: 'workflow'
  workflowName: string
  status: string
  logId?: number
}

export interface SessionLogTitleEvent extends SessionLogEventBase {
  type: 'session_title'
  title: string
}

export interface SessionLogSessionEndEvent extends SessionLogEventBase {
  type: 'session_end'
  reason?: string
}

export type SessionLogEvent =
  | SessionLogSessionStartEvent
  | SessionLogMessageEvent
  | SessionLogToolStartEvent
  | SessionLogToolEndEvent
  | SessionLogToolProgressEvent
  | SessionLogRuntimeEvent
  | SessionLogWorkflowEvent
  | SessionLogTitleEvent
  | SessionLogSessionEndEvent

// ─── Utilities ──────────────────────────────────────────────────────────

function getSessionLogDir(): string {
  return resolve(config.logPath, 'session')
}

function getSessionLogPath(sessionId: number | string): string {
  return resolve(getSessionLogDir(), `${sessionId}.jsonl`)
}

function ensureDir(): void {
  const dir = getSessionLogDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
}

// ─── Public API ─────────────────────────────────────────────────────────

/**
 * Append one JSON line to the session log file.
 * Errors are silently ignored (non-blocking).
 */
export function writeSessionLogEvent(
  sessionId: number | string,
  event: SessionLogEvent
): void {
  if (!sessionId || sessionId === 0 || sessionId === '0') return
  try {
    ensureDir()
    appendFileSync(
      getSessionLogPath(sessionId),
      JSON.stringify(event) + '\n',
      'utf-8'
    )
  } catch {
    // Non-blocking
  }
}

/**
 * Read all events from a session log file.
 * Returns empty array if file doesn't exist or on error.
 */
export function readSessionLog(sessionId: number | string): SessionLogEvent[] {
  const filePath = getSessionLogPath(sessionId)
  if (!existsSync(filePath)) return []
  try {
    const content = readFileSync(filePath, 'utf-8')
    return content
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        try {
          return JSON.parse(line) as SessionLogEvent
        } catch {
          return {
            type: 'log',
            ts: '',
            level: 'unknown',
            msg: line,
          } as SessionLogRuntimeEvent
        }
      })
  } catch {
    return []
  }
}

/** Check if a session log file exists */
export function sessionLogExists(sessionId: number | string): boolean {
  return existsSync(getSessionLogPath(sessionId))
}

/** Delete the session log file. Non-blocking on error. */
export function deleteSessionLogFile(sessionId: number | string): void {
  const filePath = getSessionLogPath(sessionId)
  if (!existsSync(filePath)) return
  try {
    unlinkSync(filePath)
  } catch {
    // Non-blocking
  }
}

/** Get the absolute path to a session log file */
export function getSessionLogFilePath(sessionId: number | string): string {
  return getSessionLogPath(sessionId)
}
