import { Router, type Router as ExpressRouter } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { useI18n } from '../../locale/index.js'
import { getClawWorkflowStore } from '../../storage/workflowStore.js'
import type { ClawWorkflowLogRow } from '../../storage/sqlite/store/workflowLog.js'

const router: ExpressRouter = Router()

function getAuth(req: unknown) {
  const r = req as AuthRequest
  return {
    userId: r.user.userId,
    tenantId: Number(r.user.tenantId),
  }
}

function formatLog(row: ClawWorkflowLogRow) {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    workflowName: row.workflow_name,
    name: row.name,
    seqId: row.seq_id,
    status: row.status,
    statusMsg: row.status_msg ?? '',
    startTime: row.start_time,
    endTime: row.end_time,
    sessionId: row.session_id,
    taskId: row.task_id,
    agentId: row.agent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function isLogDone(status: string): boolean {
  return status !== 'running'
}

/**
 * @Api /api/claw/workflowLog/list
 * @Summary List workflow logs
 * @BodyParam workflowId? number Workflow ID
 * @BodyParam workflowName? string Workflow name
 * @BodyParam status? string Status filter
 * @BodyParam dateStart? string Start date
 * @BodyParam dateEnd? string End date
 * @ReturnDataExample {"records":[{"id":1,"status":"success","seqId":1}]}
 */
router.post(
  '/claw/workflowLog/list',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId } = getAuth(req)
    const { workflowId, workflowName, status, dateStart, dateEnd } =
      req.body ?? {}
    if (!workflowId && !workflowName)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowIdRequired')
      )

    let rows = workflowId
      ? getClawWorkflowStore().workflowLog.list(Number(workflowId), tenantId)
      : getClawWorkflowStore().workflowLog.listByWorkflowName(
          String(workflowName),
          tenantId
        )
    if (status) rows = rows.filter((row) => row.status === String(status))
    if (dateStart) {
      const start = new Date(String(dateStart)).getTime()
      rows = rows.filter((row) => {
        const time = row.start_time || new Date(row.created_at).getTime()
        return time >= start
      })
    }
    if (dateEnd) {
      const end = new Date(String(dateEnd)).getTime() + 86400000
      rows = rows.filter((row) => {
        const time = row.start_time || new Date(row.created_at).getTime()
        return time <= end
      })
    }
    return success(res, { records: rows.map(formatLog) })
  })
)

/**
 * @Api /api/claw/workflowLog/get
 * @Summary Get workflow log detail
 * @BodyParam id number Workflow log ID
 * @ReturnDataExample {"record":{"id":1,"status":"success","data":{}}}
 */
router.post(
  '/claw/workflowLog/get',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id } = req.body ?? {}
    if (!id)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogIdRequired')
      )
    const row = getClawWorkflowStore().workflowLog.get(Number(id))
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogNotFound')
      )
    return success(res, {
      record: {
        ...formatLog(row),
        data: safeJsonParse(row.data, {}, 'claw.workflowLog.data'),
        logs: row.logs ?? '',
      },
    })
  })
)

/**
 * @Api /api/claw/workflowLog/logs
 * @Summary Get workflow text logs incrementally
 * @BodyParam id number Workflow log ID
 * @BodyParam startOffset? number Character offset
 * @ReturnDataExample {"content":"...","done":false,"offset":10,"total":20}
 */
router.post(
  '/claw/workflowLog/logs',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id, startOffset } = req.body ?? {}
    if (!id)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogIdRequired')
      )
    const store = getClawWorkflowStore()
    const row = store.workflowLog.get(Number(id))
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogNotFound')
      )
    const result = store.workflowLog.getLogs(
      Number(id),
      Number(startOffset) || 0
    )
    return success(res, {
      content: result?.logs ?? '',
      done: isLogDone(row.status),
      offset: Number(startOffset) || 0,
      total: result?.total ?? 0,
    })
  })
)

/**
 * @Api /api/claw/workflowLog/delete
 * @Summary Delete workflow log
 * @BodyParam id number Workflow log ID
 * @ReturnDataExample {}
 */
router.post(
  '/claw/workflowLog/delete',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id } = req.body ?? {}
    if (!id)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogIdRequired')
      )
    const row = getClawWorkflowStore().workflowLog.get(Number(id))
    if (!row || row.tenant_id !== tenantId || row.user_id !== userId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogNotFound')
      )
    getClawWorkflowStore().workflowLog.delete(Number(id))
    return success(res, {})
  })
)

export default router
