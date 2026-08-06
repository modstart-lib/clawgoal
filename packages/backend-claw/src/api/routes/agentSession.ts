/**
 * Agent Session API — manage conversation sessions.
 *
 * Routes:
 *   POST /agentSession/list       — list sessions for an agent
 *   POST /agentSession/get        — get a single session by id
 *   POST /agentSession/add        — create a new session
 *   POST /agentSession/switch     — switch active session
 *   POST /agentSession/delete     — delete a session
 *   POST /agentSession/getData    — get session data
 *   POST /agentSession/updateData — update session data
 *   POST /agentSession/edit       — update session title
 *   POST /agentSession/logUrl     — get tempFile URL for session log
 */

import { Router } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { userTempFileFromContent } from '../../../../backend/src/utils/userTempFile.js'
import { runningSessions } from '../../kernel/model.js'
import { clearExternalAgentAsks } from '../../kernel/externalAgentAsk.js'
import { useI18n } from '../../locale/index.js'
import {
  createNewSession,
  switchSession,
} from '../../storage/sessionManager.js'
import type { AgentMessageContent } from '../../storage/store/agentMessage.js'
import { clawDb } from '../../storage/store/index.js'
import {
  deleteSessionLogFile,
  readSessionLog,
  writeSessionLogEvent,
} from '../../storage/store/sessionLogWriter.js'

const router: Router = Router()

/**
 * @Api /api/claw/agentSession/list
 * @Summary List agent session
 * @BodyParam agentId number Agent ID
 * @BodyParam limit number Max results (default 50)
 * @BodyParam offset number Offset (default 0)
 * @ReturnDataExample [{"id":1,"agent_id":1,"title":"Chat Session","status":"active","created_at":"2026-01-01T00:00:00.000Z","updated_at":"2026-01-01T00:00:00.000Z"}]
 */
router.post(
  '/claw/agentSession/list',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { agentId, limit = 50, offset = 0 } = req.body ?? {}
    const agentIdNum = parseInt(String(agentId ?? 0), 10) || 0
    const sessions = clawDb.listChatSessions(
      tenantId,
      userId,
      agentIdNum,
      Math.min(Number(limit), 200),
      Number(offset)
    )
    // Annotate each session with isRunning from the in-memory processing tracker
    const annotated = (sessions ?? []).map((s: any) => ({
      ...s,
      isRunning: runningSessions.has(s.id),
    }))
    return success(res, annotated)
  })
)

/**
 * @Api /api/claw/agentSession/get
 * @Summary Get agent session
 * @BodyParam id number Session ID
 * @ReturnDataExample {"id":1,"agent_id":1,"title":"Chat Session","status":"active","created_at":"2026-01-01T00:00:00.000Z","updated_at":"2026-01-01T00:00:00.000Z"}
 */
router.post(
  '/claw/agentSession/get',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { id } = req.body ?? {}
    const sessionId = parseInt(String(id ?? 0), 10)
    if (!sessionId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    const row = clawDb.findChatSessionById(sessionId)
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )
    }
    return success(res, row)
  })
)

/**
 * @Api /api/claw/agentSession/add
 * @Summary Add agent session
 * @BodyParam agentId number Agent ID
 * @ReturnDataExample {"id":1}
 */
router.post(
  '/claw/agentSession/add',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { agentId } = req.body ?? {}
    const agentIdNum = parseInt(String(agentId ?? 0), 10) || 0
    const sessionId = createNewSession(tenantId, userId, agentIdNum, 0)
    return success(res, { id: sessionId })
  })
)

/**
 * @Api /api/claw/agentSession/switch
 * @Summary Switch agent session
 * @BodyParam agentId number Agent ID
 * @BodyParam sessionId number Target session ID
 * @ReturnDataExample {"id":1}
 */
router.post(
  '/claw/agentSession/switch',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { agentId, sessionId } = req.body ?? {}
    const agentIdNum = parseInt(String(agentId ?? 0), 10) || 0
    const sessionIdNum = parseInt(String(sessionId ?? 0), 10) || 0
    const ok = switchSession(tenantId, userId, agentIdNum, 0, sessionIdNum)
    if (!ok)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNoAccess')
      )
    return success(res, { id: sessionIdNum })
  })
)

/**
 * @Api /api/claw/agentSession/delete
 * @Summary Remove agent session
 * @BodyParam id number Session ID
 * @ReturnDataExample null
 */
router.post(
  '/claw/agentSession/delete',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { id } = req.body ?? {}
    const sessionId = parseInt(String(id ?? 0), 10)
    if (!sessionId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    const row = clawDb.findChatSessionById(sessionId)
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )
    }
    const ok = clawDb.deleteChatSession(sessionId)
    if (!ok)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.deleteFailed')
      )
    // 同步删除 claw_agent_message 和 claw_agent_message_raw
    clawDb.deleteAgentMessagesBySession(sessionId)
    clawDb.deleteAgentMessageRawBySession(sessionId)
    // 同步删除会话 JSON Lines 日志文件
    deleteSessionLogFile(sessionId)
    // 清理该会话中挂起的外部 agent 反问（避免执行器悬挂等待）
    clearExternalAgentAsks(row.agent_id, sessionId)
    return success(res, null)
  })
)

/**
 * @Api /api/claw/agentSession/getData
 * @Summary Get data agent session
 * @BodyParam id number Session ID
 * @ReturnDataExample {"data":{"key":"value"}}
 */
router.post(
  '/claw/agentSession/getData',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { id } = req.body ?? {}
    const sessionId = parseInt(String(id ?? 0), 10)
    if (!sessionId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    const row = clawDb.findChatSessionById(sessionId)
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )
    }
    const data = clawDb.getSessionData(sessionId)
    return success(res, { data })
  })
)

/**
 * @Api /api/claw/agentSession/updateData
 * @Summary Update data agent session
 * @BodyParam id number Session ID
 * @BodyParam data object JSON data to store
 * @ReturnDataExample null
 */
router.post(
  '/claw/agentSession/updateData',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { id, data } = req.body ?? {}
    const sessionId = parseInt(String(id ?? 0), 10)
    if (!sessionId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionDataMustBeObject')
      )
    }
    const row = clawDb.findChatSessionById(sessionId)
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )
    }
    clawDb.updateSessionData(sessionId, data as Record<string, unknown>)
    return success(res, null)
  })
)
/**
 * @Api /api/claw/agentSession/edit
 * @Summary Edit agent session
 * @BodyParam id number Session ID
 * @BodyParam title string Session title
 * @ReturnDataExample {"id":1}
 */
router.post(
  '/claw/agentSession/edit',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { id, title } = req.body ?? {}
    const sessionId = parseInt(String(id ?? 0), 10)
    if (!sessionId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    if (!title || typeof title !== 'string' || !title.trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    const row = clawDb.findChatSessionById(sessionId)
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )
    }
    clawDb.updateChatSession(sessionId, { title: title.trim() })
    // Write session_title event to session JSON Lines file
    writeSessionLogEvent(sessionId, {
      type: 'session_title',
      ts: new Date().toISOString(),
      title: title.trim(),
    })
    return success(res, { id: sessionId })
  })
)

/**
 * @Api /api/claw/agentSession/logUrl
 * @Summary Get session log as JSON Lines (one JSON object per line)
 * @BodyParam agentId number Agent ID
 * @BodyParam sessionId number Session ID
 * @BodyParam format? string Output format: "jsonl" (default) or "text"
 * @ReturnDataExample {"logUrl":"/api/user_temp_file/abc123.log"}
 */
router.post(
  '/claw/agentSession/logUrl',
  apiHandler(async (req, res) => {
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const { agentId, sessionId, format } = req.body ?? {}
    const agentIdNum = parseInt(String(agentId ?? 0), 10)
    const sessionIdNum = parseInt(String(sessionId ?? 0), 10)
    if (!agentIdNum || !sessionIdNum)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('paramRequired')
      )
    const session = clawDb.findChatSessionById(sessionIdNum)
    if (
      !session ||
      session.tenant_id !== tenantId ||
      session.user_id !== userId
    )
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        useI18n(req).t('claw.sessionNotFound')
      )

    const isText = format === 'text'

    // ── Read events from JSON Lines file ──
    const jsonlEvents = readSessionLog(sessionIdNum)

    let logContent: string

    if (isText) {
      // ── Text format (human-readable) ──
      const lines: string[] = []
      const sep = '='.repeat(64)
      const subSep = '\u2500'.repeat(64)

      lines.push(sep)
      lines.push(
        `  Session Log: Agent #${agentIdNum} / Session #${sessionIdNum}`
      )
      lines.push(sep)
      lines.push(`  Title:       ${session.title || '(untitled)'}`)
      lines.push(`  Created:     ${session.created_at}`)
      lines.push(`  Updated:     ${session.updated_at}`)
      lines.push(`  Messages:    ${session.message_count}`)
      lines.push(sep)
      lines.push('')

      if (jsonlEvents.length > 0) {
        for (const event of jsonlEvents) {
          switch (event.type) {
            case 'session_start':
              lines.push(subSep)
              lines.push(`  [Session Start]  ${event.ts}`)
              if (event.title) lines.push(`  Title: ${event.title}`)
              lines.push('')
              break

            case 'message': {
              const roleLabel = event.role === 'user' ? '[User]' : '[Assistant]'
              lines.push(subSep)
              lines.push(`  ${roleLabel}  ${event.ts}`)
              lines.push(subSep)
              if (event.text) {
                for (const tl of event.text.split('\n')) {
                  lines.push(`  ${tl}`)
                }
              }
              const c = event.content
              if (c) {
                const meta = c as Record<string, unknown>
                if (Array.isArray(meta.images) && meta.images.length > 0) {
                  lines.push(`  [Images: ${meta.images.length}]`)
                  for (const img of meta.images)
                    lines.push(`    ${String(img)}`)
                }
                if (Array.isArray(meta.files) && meta.files.length > 0) {
                  lines.push(`  [Files: ${meta.files.length}]`)
                  for (const f of meta.files) lines.push(`    ${String(f)}`)
                }
                if (meta.stage) {
                  const s = meta.stage as Record<string, unknown>
                  const icon =
                    s.status === 'success'
                      ? '\u2713'
                      : s.status === 'error'
                        ? '\u2717'
                        : '\u25E6'
                  lines.push(
                    `  [Stage] ${icon} ${String(s.title)} (${String(s.status)})`
                  )
                  if (s.success) lines.push(`    \u2192 ${String(s.success)}`)
                  if (s.error) lines.push(`    \u2717 ${String(s.error)}`)
                }
                if (meta.workflow) {
                  const w = meta.workflow as Record<string, unknown>
                  lines.push(
                    `  [Workflow] ${String(w.title)} (${String(w.status)})`
                  )
                  if (w.summary) lines.push(`    Summary: ${String(w.summary)}`)
                }
                if (meta.review) {
                  const r = meta.review as Record<string, unknown>
                  lines.push(
                    `  [Review] ${String(r.title)} (${String(r.status)})`
                  )
                  lines.push(
                    `    Type: ${String(r.type)}  Summary: ${String(r.summary)}`
                  )
                }
                if (Array.isArray(meta.asks) && meta.asks.length > 0) {
                  for (const ask of meta.asks as Record<string, unknown>[]) {
                    lines.push(`  [Ask] ${String(ask.question)}`)
                    if (ask.answered)
                      lines.push(`    Answered: ${String(ask.answered)}`)
                  }
                }
                if (meta.source) lines.push(`  [Source] ${String(meta.source)}`)
                if (meta.meta && typeof meta.meta === 'object') {
                  const metaStr = JSON.stringify(meta.meta, null, 2).replace(
                    /\n/g,
                    '\n    '
                  )
                  lines.push(`  [Meta] ${metaStr}`)
                }
              }
              lines.push('')
              break
            }

            case 'tool_start':
              lines.push(`  [Tool Start] ${event.ts}`)
              lines.push(`    Tool: ${event.toolName} (${event.title})`)
              if (event.params && Object.keys(event.params).length > 0) {
                lines.push(
                  `    Params: ${JSON.stringify(event.params).slice(0, 500)}`
                )
              }
              lines.push('')
              break

            case 'tool_end':
              lines.push(
                `  [Tool End] ${event.ts} ${event.success ? '\u2713' : '\u2717'} ${event.toolName} (${event.durationMs}ms)`
              )
              if (event.result)
                lines.push(`    Result: ${event.result.slice(0, 500)}`)
              lines.push('')
              break

            case 'tool_progress':
              lines.push(
                `  [Tool Progress] ${event.ts} [${event.stepStatus}] ${event.stepTitle}`
              )
              if (event.stepContent)
                lines.push(`    ${event.stepContent.slice(0, 300)}`)
              lines.push('')
              break

            case 'log': {
              const lvl =
                event.level === 'error'
                  ? 'ERR'
                  : event.level === 'warn'
                    ? 'WRN'
                    : event.level === 'info'
                      ? 'INF'
                      : event.level === 'debug'
                        ? 'DBG'
                        : '?'
              const dataStr = event.data
                ? `  ${JSON.stringify(event.data).slice(0, 300)}`
                : ''
              lines.push(`  [${event.ts}] ${lvl} ${event.msg}${dataStr}`)
              break
            }

            case 'workflow':
              lines.push(
                `  [Workflow] ${event.ts} ${event.workflowName} (${event.status})`
              )
              if (event.logId) lines.push(`    LogId: ${event.logId}`)
              lines.push('')
              break

            case 'session_title':
              lines.push(
                `  [Session Title] ${event.ts} \u2192 "${event.title}"`
              )
              lines.push('')
              break

            case 'session_end':
              lines.push(`  [Session End] ${event.ts}`)
              if (event.reason) lines.push(`    Reason: ${event.reason}`)
              lines.push('')
              break
          }
        }
      } else {
        // Fallback: text format from DB (legacy)
        const messages = clawDb.listRecentAgentMessages(
          tenantId,
          userId,
          agentIdNum,
          99999,
          sessionIdNum
        )
        if (messages.length === 0) {
          lines.push('  (no messages in this session)')
        } else {
          for (const msg of messages) {
            const content = safeJsonParse(
              msg.content,
              null
            ) as AgentMessageContent | null
            if (!content) continue
            const roleLabel = msg.role === 'user' ? '[User]' : '[Assistant]'
            lines.push(subSep)
            lines.push(`  ${roleLabel}  ${msg.created_at || ''}`)
            lines.push(subSep)
            if (content.text) {
              for (const tl of content.text.split('\n')) lines.push(`  ${tl}`)
            }
            if (content.stage) {
              const s = content.stage
              const icon =
                s.status === 'success'
                  ? '\u2713'
                  : s.status === 'error'
                    ? '\u2717'
                    : '\u25E6'
              lines.push(`  [Stage] ${icon} ${s.title} (${s.status})`)
              if (s.success) lines.push(`    \u2192 ${s.success}`)
              if (s.error) lines.push(`    \u2717 ${s.error}`)
            }
            lines.push('')
          }
        }
      }
      logContent = lines.join('\n')
    } else {
      // ── JSON Lines format (raw, one JSON per line) ──
      if (jsonlEvents.length > 0) {
        logContent = jsonlEvents.map((e) => JSON.stringify(e)).join('\n') + '\n'
      } else {
        // Fallback: build JSON Lines from DB
        const jsonLines: string[] = []
        // Session start header
        jsonLines.push(
          JSON.stringify({
            type: 'session_start',
            ts: session.created_at,
            agentId: agentIdNum,
            userId,
            tenantId,
            title: session.title || undefined,
          })
        )
        const messages = clawDb.listRecentAgentMessages(
          tenantId,
          userId,
          agentIdNum,
          99999,
          sessionIdNum
        )
        for (const msg of messages) {
          const content = safeJsonParse(
            msg.content,
            null
          ) as AgentMessageContent | null
          jsonLines.push(
            JSON.stringify({
              type: 'message',
              ts: msg.created_at || new Date().toISOString(),
              role: msg.role,
              msgId: msg.id,
              text: content?.text || undefined,
              content: content || undefined,
            })
          )
        }
        logContent = jsonLines.join('\n') + '\n'
      }
    }

    const pathKey = `alog${agentIdNum}s${sessionIdNum}`
    const logUrl = await userTempFileFromContent(
      logContent,
      7 * 24 * 3600,
      pathKey,
      'log'
    )
    return success(res, { logUrl, isDebug: true })
  })
)

export default router
