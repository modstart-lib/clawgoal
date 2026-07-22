/**
 * WorkspaceHost API routes
 *
 * Routes:
 *   POST /workspaceHost/list           — 列出所有工作主机
 *   POST /workspaceHost/add            — 新增工作主机
 *   POST /workspaceHost/edit           — 更新工作主机
 *   POST /workspaceHost/delete         — 删除工作主机
 *   POST /workspaceHost/resetToken     — 重置连接 Token
 *   POST /workspaceHost/aiExecutor/setEnable — 启用/禁用 AI 执行器
 *   POST /workspaceHost/aiExecutor/model/setEnable — 启用/禁用 AI 执行器模型
 *   POST /workspaceHost/requestSync    — 请求同步 AI 执行器列表
 */

import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { useI18n } from '../../locale/index.js'
import { LOCAL_WORKSPACE_HOST_ID } from '../../workspaceHost/controller.js'
import { localWorkspaceHostController } from '../../workspaceHost/localController.js'
import { RemoteWorkspaceHostController } from '../../workspaceHost/wsController.js'
import { getClawWorkspaceHostWs } from '../../index.js'
import { clawDb } from '../../storage/store/index.js'
import {
  readExecuteLogFile,
  deleteExecuteLogFile,
  getExecuteLogFileSize,
} from '../../storage/store/workspaceHostExecuteLogWrite.js'
import type {
  AddWorkspaceHostInput,
  WorkspaceHostRow,
  AiExecutorInfo,
  UpdateWorkspaceHostInput,
} from '../../storage/store/types.js'
import type { PaginateExecuteLogInput } from '../../storage/store/workspaceHostExecuteLog.js'

const router: Router = Router()

/** Parse the JSON ai_executors field into an array (or null) for client consumption */
function serializeWorkspaceHost(row: WorkspaceHostRow) {
  let aiExecutors = null
  if (row.ai_executors) {
    aiExecutors = safeJsonParse(
      row.ai_executors,
      null,
      'workspaceHost.aiExecutors'
    )
  }
  let icon = null
  if (row.icon) {
    icon = safeJsonParse(row.icon, null, 'workspaceHost.icon')
  }
  let systemStats = null
  if (row.system_stats) {
    systemStats = safeJsonParse(
      row.system_stats,
      null,
      'workspaceHost.systemStats'
    )
  }
  const { ai_executors, system_stats, ...rest } = row
  return { ...rest, aiExecutors, systemStats, icon }
}

/**
 * @Api /api/claw/workspaceHost/list
 * @Summary List workspaceHost
 * @ReturnDataExample [{"id":-1,"title":"Local","token":"","aiExecutors":[]}]
 */
router.post(
  '/claw/workspaceHost/list',
  apiHandler(async (req, res) => {
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const workspaceHosts = clawDb
      .findAllWorkspaceHosts(tenantId, userId)
      .map(serializeWorkspaceHost)
    // 本机工作主机始终排在第一位
    const localRow = await localWorkspaceHostController.getWorkspaceHostRow(
      tenantId,
      userId
    )
    return success(res, [serializeWorkspaceHost(localRow), ...workspaceHosts])
  })
)

/**
 * @Api /api/claw/workspaceHost/add
 * @Summary Add workspaceHost
 * @BodyParam title string Display title
 * @ReturnDataExample {"id":1,"title":"WorkspaceHost","token":"xxx"}
 */
router.post(
  '/claw/workspaceHost/add',
  apiHandler(async (req, res) => {
    const { title, icon } = req.body as AddWorkspaceHostInput
    const { t } = useI18n(req)
    if (!title) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostFieldsRequired')
      )
    }
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const row = clawDb.insertWorkspaceHost({
      tenantId,
      userId,
      title,
      icon,
    })
    return success(
      res,
      serializeWorkspaceHost(row),
      t('claw.workspaceHostCreated')
    )
  })
)

/**
 * @Api /api/claw/workspaceHost/edit
 * @Summary Edit workspaceHost
 * @BodyParam id number WorkspaceHost ID
 * @BodyParam title string? Updated title
 * @ReturnDataExample {"id":1,"title":"Updated"}
 */
router.post(
  '/claw/workspaceHost/edit',
  apiHandler(async (req, res) => {
    const { id } = req.body as {
      id: number
    } & UpdateWorkspaceHostInput
    const { t } = useI18n(req)
    if (!id) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    if (id === LOCAL_WORKSPACE_HOST_ID) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostLocalCannotEdit')
      )
    }
    const existing = clawDb.findWorkspaceHostById(id)
    if (!existing) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    // 只传递请求中出现的字段
    const updateData: Record<string, unknown> = {}
    if (req.body.title !== undefined) updateData.title = req.body.title
    if (req.body.icon !== undefined) updateData.icon = req.body.icon
    clawDb.updateWorkspaceHost(id, updateData as any)
    return success(
      res,
      serializeWorkspaceHost(clawDb.findWorkspaceHostById(id)!)
    )
  })
)

/**
 * @Api /api/claw/workspaceHost/delete
 * @Summary Remove workspaceHost
 * @BodyParam id number WorkspaceHost ID
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/workspaceHost/delete',
  apiHandler(async (req, res) => {
    const { id } = req.body as { id: number }
    const { t } = useI18n(req)
    if (!id) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    if (id === LOCAL_WORKSPACE_HOST_ID) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostLocalCannotDelete')
      )
    }
    const ok = clawDb.deleteWorkspaceHost(id)
    if (!ok) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    return success(res, null, t('claw.workspaceHostDeleted'))
  })
)

/**
 * @Api /api/claw/workspaceHost/resetToken
 * @Summary Reset workspaceHost connection token
 * @BodyParam id number WorkspaceHost ID
 * @ReturnDataExample {"id":1,"title":"WorkspaceHost","token":"xxx"}
 */
router.post(
  '/claw/workspaceHost/resetToken',
  apiHandler(async (req, res) => {
    const { id } = req.body as { id: number }
    const { t } = useI18n(req)
    if (!id) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    if (id === LOCAL_WORKSPACE_HOST_ID) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostLocalCannotEdit')
      )
    }
    const existing = clawDb.findWorkspaceHostById(id)
    if (!existing) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    clawDb.updateWorkspaceHost(id, {
      token: randomUUID().replace(/-/g, ''),
    })
    getClawWorkspaceHostWs().disconnectWorkspaceHost(id)
    return success(
      res,
      serializeWorkspaceHost(clawDb.findWorkspaceHostById(id)!)
    )
  })
)

/**
 * @Api /api/claw/workspaceHost/aiExecutor/setEnable
 * @Summary Set enable state workspaceHost aiExecutor
 * @BodyParam id number WorkspaceHost ID
 * @BodyParam name string AiExecutor name
 * @BodyParam enable boolean Enable or disable the aiExecutor
 * @ReturnDataExample {"id":1,"aiExecutors":[{"name":"aiExecutor1","enable":true}]}
 */
router.post(
  '/claw/workspaceHost/aiExecutor/setEnable',
  apiHandler(async (req, res) => {
    const { id, name, enable } = req.body as {
      id: number
      name: string
      enable: boolean
    }
    const { t } = useI18n(req)
    if (id === undefined || id === null || !name || enable === undefined) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.invalidInput'))
    }
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId

    // 本机工作主机
    if (id === LOCAL_WORKSPACE_HOST_ID) {
      await localWorkspaceHostController.setAiExecutorEnable(
        name,
        enable,
        tenantId,
        userId
      )
      const localRow = await localWorkspaceHostController.getWorkspaceHostRow(
        tenantId,
        userId
      )
      return success(res, serializeWorkspaceHost(localRow))
    }

    const existing = clawDb.findWorkspaceHostById(id)
    if (!existing) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    let aiExecutors: AiExecutorInfo[] = []
    if (existing.ai_executors) {
      aiExecutors = safeJsonParse(
        existing.ai_executors,
        [],
        'workspaceHost.aiExecutors'
      )
    }
    const idx = aiExecutors.findIndex((e) => e.name === name)
    if (idx === -1) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.aiExecutorNotFound')
      )
    }
    aiExecutors[idx] = { ...aiExecutors[idx], enable }
    clawDb.updateWorkspaceHost(id, { aiExecutors })
    return success(
      res,
      serializeWorkspaceHost(clawDb.findWorkspaceHostById(id)!)
    )
  })
)

/**
 * @Api /api/claw/workspaceHost/aiExecutor/model/setEnable
 * @Summary Set enable state workspaceHost aiExecutor model
 * @BodyParam id number WorkspaceHost ID
 * @BodyParam name string AiExecutor name
 * @BodyParam model string Model name
 * @BodyParam enable boolean Enable or disable the model
 * @ReturnDataExample {"id":1,"aiExecutors":[{"name":"opencode","models":[{"name":"default","enable":true}]}]}
 */
router.post(
  '/claw/workspaceHost/aiExecutor/model/setEnable',
  apiHandler(async (req, res) => {
    const { id, name, model, enable } = req.body as {
      id: number
      name: string
      model: string
      enable: boolean
    }
    const { t } = useI18n(req)
    if (
      id === undefined ||
      id === null ||
      !name ||
      !model ||
      enable === undefined
    ) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.invalidInput'))
    }
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId

    if (id === LOCAL_WORKSPACE_HOST_ID) {
      await localWorkspaceHostController.setAiExecutorModelEnable(
        name,
        model,
        enable,
        tenantId,
        userId
      )
      const localRow = await localWorkspaceHostController.getWorkspaceHostRow(
        tenantId,
        userId
      )
      return success(res, serializeWorkspaceHost(localRow))
    }

    const existing = clawDb.findWorkspaceHostById(id)
    if (!existing) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    let aiExecutors: AiExecutorInfo[] = []
    if (existing.ai_executors) {
      aiExecutors = safeJsonParse(
        existing.ai_executors,
        [],
        'workspaceHost.aiExecutors'
      )
    }
    const executor = aiExecutors.find((e) => e.name === name)
    if (!executor) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.aiExecutorNotFound')
      )
    }
    const models =
      executor.models && executor.models.length > 0
        ? [...executor.models]
        : [{ name: 'default', title: 'default', enable: true }]
    const modelIdx = models.findIndex((item) => item.name === model)
    if (modelIdx === -1) {
      models.push({ name: model, title: model, enable })
    } else {
      models[modelIdx] = { ...models[modelIdx], enable }
    }
    executor.models = models
    clawDb.updateWorkspaceHost(id, { aiExecutors })
    return success(
      res,
      serializeWorkspaceHost(clawDb.findWorkspaceHostById(id)!)
    )
  })
)

/**
 * @Api /api/claw/workspaceHost/requestSync
 * @Summary Request sync workspaceHost
 * @BodyParam id number WorkspaceHost ID
 * @ReturnDataExample {"sent":true}
 */
router.post(
  '/claw/workspaceHost/requestSync',
  apiHandler(async (req, res) => {
    const { id } = req.body as { id: number }
    const { t } = useI18n(req)
    if (id === undefined || id === null) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId

    // 本机工作主机
    if (id === LOCAL_WORKSPACE_HOST_ID) {
      const sent = await localWorkspaceHostController.requestSync(
        tenantId,
        userId
      )
      return success(res, { sent })
    }

    const existing = clawDb.findWorkspaceHostById(id)
    if (!existing) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workspaceHostNotFound').replace('{id}', String(id))
      )
    }
    const sent = new RemoteWorkspaceHostController(id).requestSync(
      tenantId,
      userId
    )
    return success(res, { sent })
  })
)

// ─── WorkspaceHost Execute Log ─────────────────────────────────────────────

/**
 * @Api /api/claw/workspaceHost/executeLog/paginate
 * @Summary Paginate workspaceHost execute logs
 * @BodyParam page number Page number (default 1)
 * @BodyParam pageSize number Page size (default 20)
 * @BodyParam keyword string? Search keyword
 * @BodyParam status string? Filter by status (running|success|fail)
 * @BodyParam workspaceHostId number? Filter by workspaceHost id
 * @ReturnDataExample {"records":[{"id":1,"aiExecutorName":"opencode","status":"success"}],"total":1}
 */
router.post(
  '/claw/workspaceHost/executeLog/paginate',
  apiHandler(async (req, res) => {
    const userId = (req as unknown as AuthRequest).user.userId
    const tenantId = (req as unknown as AuthRequest).user.tenantId
    const { page, pageSize, keyword, status, workspaceHostId } =
      req.body as PaginateExecuteLogInput & {
        page?: number
        pageSize?: number
      }
    const input: PaginateExecuteLogInput = {
      tenantId,
      userId,
      page: page ?? 1,
      pageSize: pageSize ?? 20,
      keyword,
      status: status as any,
      workspaceHostId,
    }
    const result = clawDb.paginateWorkspaceHostExecuteLogs(input)
    return success(res, result)
  })
)

/**
 * @Api /api/claw/workspaceHost/executeLog/get
 * @Summary Get workspaceHost execute log detail (with file content)
 * @BodyParam id number Log record ID
 * @ReturnDataExample {"record":{"id":1,"aiExecutorName":"opencode","status":"success"},"logLines":[]}
 */
router.post(
  '/claw/workspaceHost/executeLog/get',
  apiHandler(async (req, res) => {
    const { id } = req.body as { id: number }
    const { t } = useI18n(req)
    if (!id) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    const record = clawDb.findWorkspaceHostExecuteLogById(id)
    if (!record) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.executeLogNotFound')
      )
    }
    const logLines = readExecuteLogFile(id)
    const fileSize = getExecuteLogFileSize(id)
    return success(res, { record, logLines, fileSize })
  })
)

/**
 * @Api /api/claw/workspaceHost/executeLog/delete
 * @Summary Delete workspaceHost execute log
 * @BodyParam id number Log record ID
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/workspaceHost/executeLog/delete',
  apiHandler(async (req, res) => {
    const { id } = req.body as { id: number }
    const { t } = useI18n(req)
    if (!id) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    }
    const ok = clawDb.deleteWorkspaceHostExecuteLog(id)
    if (!ok) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.executeLogNotFound')
      )
    }
    deleteExecuteLogFile(id)
    return success(res, null, t('claw.workspaceHostDeleted'))
  })
)

export default router
