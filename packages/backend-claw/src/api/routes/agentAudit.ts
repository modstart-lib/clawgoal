/**
 * AgentAudit API routes
 *
 * Routes:
 *   POST /claw/agentAudit/get      — 获取审核详情
 *   POST /claw/agentAudit/approve  — 批准代码变更
 *   POST /claw/agentAudit/reject   — 继续修改代码变更（附带修改建议）
 *   POST /claw/agentAudit/cancel   — 取消审核并终止整个工作流
 */
import { Router, type IRouter } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants'
import { apiHandler } from '../../../../backend/src/utils/api'
import { error, success } from '../../../../backend/src/utils/response'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { eventBus } from '../../event/eventBus.js'
import { clawDb } from '../../storage/store/index.js'
import type { AgentAuditDiffContent } from '../../storage/store/agentAudit.js'
import { useI18n } from '../../locale/index.js'

const router: IRouter = Router()

function canSubmitFeedback(input: {
  status: string
  decision: 'approved' | 'rejected' | 'cancelled'
  comment?: string
  comments?: unknown
}): boolean {
  if (input.status !== 'pending') return false
  if (input.decision !== 'rejected') return true
  return (
    Boolean(input.comment?.trim()) ||
    (Array.isArray(input.comments) && input.comments.length > 0)
  )
}

/**
 * @Api /claw/agentAudit/list
 * @Summary List audit records
 * @BodyParam agentId? number Agent ID
 * @BodyParam sessionId? number Session ID
 * @BodyParam status? string Audit status
 * @BodyParam limit? number Limit
 * @ReturnDataExample {"records":[{"id":1,"status":"pending","type":"diff"}]}
 */
router.post(
  '/claw/agentAudit/list',
  apiHandler(async (req, res) => {
    const auth = (req as unknown as AuthRequest).user
    const { agentId, sessionId, status, limit } = req.body ?? {}
    const records = clawDb
      .listAgentAudits(auth.tenantId, auth.userId, {
        agentId: agentId ? Number(agentId) : undefined,
        sessionId: sessionId ? Number(sessionId) : undefined,
        status: status ? String(status) : undefined,
        limit: limit ? Number(limit) : 20,
      })
      .map((audit) => {
        const content: AgentAuditDiffContent = safeJsonParse(
          audit.content,
          {} as AgentAuditDiffContent,
          'agentAudit.content'
        )
        return {
          id: audit.id,
          status: audit.status,
          type: audit.type,
          agentId: audit.agent_id,
          taskId: audit.task_id,
          sessionId: audit.session_id,
          summary: content.summary || '',
          createdAt: audit.created_at,
        }
      })
    return success(res, { records })
  })
)

/**
 * @Api /claw/agentAudit/get
 * @Summary Get audit record
 * @BodyParam auditId number Audit ID
 * @ReturnDataExample {"audit":{"id":1,"status":"pending","content":{"diffs":{},"summary":"..."}}}
 */
router.post(
  '/claw/agentAudit/get',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { auditId } = req.body
    const userId = (req as unknown as AuthRequest).user.userId

    if (!auditId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditIdRequired'))

    const audit = clawDb.findAgentAuditByIdAndUser(Number(auditId), userId)
    if (!audit)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditNotFound'))

    const content: AgentAuditDiffContent = safeJsonParse(
      audit.content,
      {} as AgentAuditDiffContent,
      'agentAudit.content'
    )

    return success(res, {
      audit: {
        id: audit.id,
        status: audit.status,
        type: audit.type,
        createdAt: audit.created_at,
        agentId: audit.agent_id,
        taskId: audit.task_id,
        sessionId: audit.session_id,
        content,
      },
    })
  })
)

/**
 * @Api /claw/agentAudit/approve
 * @Summary Approve code changes and resume workflow
 * @BodyParam auditId number Audit ID
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentAudit/approve',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { auditId } = req.body
    const userId = (req as unknown as AuthRequest).user.userId

    if (!auditId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditIdRequired'))

    const audit = clawDb.findAgentAuditByIdAndUser(Number(auditId), userId)
    if (!audit)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditNotFound'))
    if (!canSubmitFeedback({ status: audit.status, decision: 'approved' }))
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.auditAlreadyHandled')
      )
    await eventBus.emit('claw:audit:feedbackRequested', {
      auditId: Number(auditId),
      tenantId: audit.tenant_id,
      userId,
      decision: 'approved',
      sourceChannel: 'web',
    })

    return success(res, { success: true })
  })
)

/**
 * @Api /claw/agentAudit/reject
 * @Summary Continue code changes with review comments
 * @BodyParam auditId number Audit ID
 * @BodyParam comments Array<{file:string,text:string}> Inline file comments
 * @BodyParam rejectMessage string Overall rejection message
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentAudit/reject',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { auditId, comments = [], rejectMessage = '' } = req.body
    const userId = (req as unknown as AuthRequest).user.userId

    if (!auditId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditIdRequired'))

    const audit = clawDb.findAgentAuditByIdAndUser(Number(auditId), userId)
    if (!audit)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditNotFound'))
    if (
      !canSubmitFeedback({
        status: audit.status,
        decision: 'rejected',
        comment: String(rejectMessage),
        comments,
      })
    )
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        !String(rejectMessage).trim() &&
          (!Array.isArray(comments) || comments.length === 0)
          ? t('claw.auditRejectReasonRequired')
          : t('claw.auditAlreadyHandled')
      )
    await eventBus.emit('claw:audit:feedbackRequested', {
      auditId: Number(auditId),
      tenantId: audit.tenant_id,
      userId,
      decision: 'rejected',
      comment: String(rejectMessage),
      comments: Array.isArray(comments) ? comments : [],
      sourceChannel: 'web',
    })

    return success(res, { success: true })
  })
)

/**
 * @Api /claw/agentAudit/cancel
 * @Summary Cancel audit and terminate workflow
 * @BodyParam auditId number Audit ID
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentAudit/cancel',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { auditId } = req.body
    const userId = (req as unknown as AuthRequest).user.userId

    if (!auditId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditIdRequired'))

    const audit = clawDb.findAgentAuditByIdAndUser(Number(auditId), userId)
    if (!audit)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.auditNotFound'))
    if (!canSubmitFeedback({ status: audit.status, decision: 'cancelled' }))
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.auditAlreadyHandled')
      )
    await eventBus.emit('claw:audit:feedbackRequested', {
      auditId: Number(auditId),
      tenantId: audit.tenant_id,
      userId,
      decision: 'cancelled',
      sourceChannel: 'web',
    })

    return success(res, { success: true })
  })
)

export default router
