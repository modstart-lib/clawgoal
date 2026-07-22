/**
 * Test-only Chat API — synchronous HTTP endpoints for agent testing.
 * Only active when AUTO_TEST_MODE=1. Bypasses WebSocket to enable
 * direct HTTP testing of agent role conversation and workflow paths.
 *
 * Routes:
 *   POST /claw/mock/chat        — send a message to an agent
 *   POST /claw/mock/testAgent   — send a message to an agent by roleName (real LLM)
 */

import { Router } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { apiHandler } from '../../../../backend/src/utils/api'
import { ResponseCodes } from '../../../../backend/src/api/types/constants'
import { error, success } from '../../../../backend/src/utils/response'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { agentManager } from '../../agent/index.js'
import { clawMessage } from '../../types/index.js'
import { handleAgentTurn } from '../../kernel/agentTurnService.js'
import { createLogger } from '../../kernel/logger.js'
import { createNewSession } from '../../storage/sessionManager.js'
import { clawDb } from '../../storage/store/index.js'
import { useI18n } from '../../locale/index.js'

const router: Router = Router()
const logger = createLogger('mock-chat')

/** 将 HTTP(S) 图片 URL 下载并转为 base64，供不支持 URL 的模型使用 */
async function fetchImageAsBase64(
  url: string
): Promise<{ data: string; mimeType: string }> {
  const resp = await fetch(url)
  if (!resp.ok)
    throw new Error(`fetch image failed: HTTP ${resp.status} ${url}`)
  const mimeType = (resp.headers.get('content-type') ?? 'image/jpeg')
    .split(';')[0]
    .trim()
  const buffer = await resp.arrayBuffer()
  const data = Buffer.from(buffer).toString('base64')
  return { data, mimeType }
}

/**
 * @Api /api/claw/mock/chat
 * @Summary Test-only: send message to agent synchronously (AUTO_TEST_MODE=1 required)
 * @BodyParam agentId number Agent ID
 * @BodyParam text string User message text
 * @BodyParam sessionId? number Existing session ID (auto-created if omitted)
 * @BodyParam taskId? number Task ID for task session resume
 * @BodyParam workflowName? string Run named workflow directly, bypassing intent router
 * @ReturnDataExample {"reply":"...","sessionId":1,"status":"completed"}
 */
router.post(
  '/claw/mock/chat',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    if (process.env.AUTO_TEST_MODE !== '1') {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockTestOnlyAvailable')
      )
    }

    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const {
      agentId,
      text,
      sessionId: rawSessionId,
      taskId: rawTaskId,
      workflowName,
    } = req.body ?? {}

    const agentIdNum = parseInt(String(agentId ?? 0), 10)
    if (!agentIdNum)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockAgentIdRequired')
      )
    if (!text || !String(text).trim())
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.mockTextRequired'))

    const agent = agentManager.get(agentIdNum)
    if (!agent)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockAgentNotFound') + `: ${agentIdNum}`
      )

    const sessionId = rawSessionId
      ? parseInt(String(rawSessionId), 10)
      : createNewSession(tenantId, userId, agentIdNum, 0)

    const taskId = rawTaskId ? parseInt(String(rawTaskId), 10) : undefined

    const content = clawMessage.text(String(text).trim())

    const result = await handleAgentTurn({
      source: 'api',
      tenantId,
      userId,
      agentId: agent.id,
      sessionId,
      taskId,
      content,
      workflowName: workflowName ? String(workflowName) : undefined,
    })
    const reply =
      result.type === 'completed'
        ? result.text
        : result.type === 'aborted'
          ? result.text
          : result.type === 'failed'
            ? result.error
            : result.reason === 'asks'
              ? '工作流已暂停，等待用户输入。'
              : result.reason === 'review'
                ? '工作流已暂停，等待审核。'
                : '工作流已暂停，等待继续执行。'

    return success(res, {
      reply,
      sessionId,
      status: result.type,
      reason: result.type === 'paused' ? result.reason : undefined,
    })
  })
)

/**
 * @Api /api/claw/mock/testAgent
 * @Summary Test-only: run a real LLM conversation by roleName (AUTO_TEST_MODE=1 required)
 * @BodyParam roleName string Agent role name (writer/programer/researcher/sparkCatcher/supervisor)
 * @BodyParam text string User message text
 * @BodyParam imageUrl? string Image URL to send alongside the text (triggers image message type)
 * @BodyParam workflowName? string Run named workflow directly, bypassing intent router
 * @BodyParam sessionId? number Existing session ID (auto-created if omitted)
 * @ReturnDataExample {"reply":"...","sessionId":1,"steps":{"workflow":null,"nodes":[],"rawMessages":[]}}
 */
router.post(
  '/claw/mock/testAgent',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    if (process.env.AUTO_TEST_MODE !== '1') {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockTestOnlyAvailable')
      )
    }

    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const userId = (req as unknown as AuthRequest).user.userId
    const {
      roleName,
      text,
      imageUrl,
      workflowName,
      sessionId: rawSessionId,
    } = req.body ?? {}

    if (!roleName || !String(roleName).trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockRoleNameRequired')
      )
    if (!text || !String(text).trim())
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.mockTextRequired'))

    const agent = agentManager
      .listAll()
      .find((a) => a.roleName === String(roleName).trim())
    if (!agent)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.mockAgentByRoleNotFound') + `: ${roleName}`
      )

    const agentId = Number(agent.id)
    const sessionId = rawSessionId
      ? parseInt(String(rawSessionId), 10)
      : createNewSession(tenantId, userId, agentId, 0)

    let content
    if (imageUrl) {
      const imgUrl = String(imageUrl).trim()
      try {
        const { data, mimeType } = await fetchImageAsBase64(imgUrl)
        content = clawMessage.image({
          data,
          mimeType,
          caption: String(text).trim(),
        })
      } catch {
        content = clawMessage.image({
          url: imgUrl,
          caption: String(text).trim(),
        })
      }
    } else {
      content = clawMessage.text(String(text).trim())
    }
    const startedAt = Date.now()
    logger.info(
      `${'▶'.repeat(60)} [TEST] roleName=${roleName}  sessionId=${sessionId}  text="${String(text).trim().slice(0, 60)}"${imageUrl ? `  imageUrl=${String(imageUrl).trim().slice(0, 80)}` : ''}`
    )

    const result = await handleAgentTurn({
      source: 'api',
      tenantId,
      userId,
      agentId,
      sessionId,
      content,
      workflowName: workflowName ? String(workflowName) : undefined,
    })
    const reply =
      result.type === 'completed'
        ? result.text
        : result.type === 'aborted'
          ? result.text
          : result.type === 'failed'
            ? result.error
            : result.reason === 'asks'
              ? '工作流已暂停，等待用户输入。'
              : result.reason === 'review'
                ? '工作流已暂停，等待审核。'
                : '工作流已暂停，等待继续执行。'

    const durationMs = Date.now() - startedAt

    // ─── Collect execution steps from DB for test visibility ──────────────
    const steps = collectSteps(tenantId, userId, agentId, sessionId, durationMs)

    return success(res, {
      reply,
      sessionId,
      steps,
      status: result.type,
      reason: result.type === 'paused' ? result.reason : undefined,
    })
  })
)

/** Collect workflow execution steps from DB after a run. */
function collectSteps(
  tenantId: number,
  userId: number,
  agentId: number,
  sessionId: number,
  durationMs: number
): Record<string, unknown> {
  const steps: Record<string, unknown> = {
    workflow: null,
    nodes: [],
    rawMessages: [],
  }
  try {
    const workflows = clawDb.listAgentWorkflows(
      tenantId,
      userId,
      agentId,
      sessionId,
      1
    )
    const wf = workflows[0]
    if (wf) {
      const wfState = safeJsonParse(wf.state, {}, 'mock.wfState') as Record<
        string,
        any
      >
      const wfDuration =
        wf.end_at && wf.start_at
          ? new Date(wf.end_at).getTime() - new Date(wf.start_at).getTime()
          : durationMs
      steps.workflow = {
        id: wf.id,
        workflow: wfState.workflow ?? '',
        status: wf.status,
        durationMs: wfDuration,
      }
      const nodeRows = clawDb.listAgentWorkflowNodes(wf.id)
      steps.nodes = nodeRows.map((n) => {
        const ns = safeJsonParse(n.state, {}, 'mock.nodeState') as Record<
          string,
          any
        >
        const nd =
          n.end_at && n.start_at
            ? new Date(n.end_at).getTime() - new Date(n.start_at).getTime()
            : null
        return {
          nodeId: ns.nodeId ?? '',
          nodeType: ns.nodeType ?? '',
          nodeTitle: ns.nodeTitle ?? '',
          status: n.status,
          durationMs: nd,
          model: ns.model ?? '',
          tools: Array.isArray(ns.tools) ? ns.tools : [],
        }
      })
    }
    const rawRows = clawDb.listAgentMessageRawBySession(sessionId, 200)
    steps.rawMessages = rawRows.map((r) => {
      return safeJsonParse(r.message, { raw: r.message }, 'mock.rawMessage')
    })
    try {
      const audits = clawDb.listAgentAudits(tenantId, userId)
      const recentAudit = audits.find((a) => a.session_id === sessionId)
      if (recentAudit)
        steps.recentAudit = { id: recentAudit.id, status: recentAudit.status }
    } catch {
      /* ignore */
    }
  } catch (e) {
    logger.warn(`collectSteps: ${String(e)}`)
  }
  return steps
}

export default router
