import { Router, type Router as ExpressRouter } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { useI18n } from '../../locale/index.js'
import {
  ensureAgentBuiltinWorkflowSettings,
  getClawWorkflow,
  listClawWorkflows,
  runClawWorkflow,
} from '../../kernel/clawWorkflowService.js'
import { extractUserWorkflowInputSchema } from '../../kernel/workflowInputSchema.js'
import { getClawWorkflowStore } from '../../storage/workflowStore.js'
import { agentManager } from '../../agent/index.js'

const router: ExpressRouter = Router()

function getAuth(req: unknown) {
  const r = req as AuthRequest
  return {
    userId: r.user.userId,
    tenantId: Number(r.user.tenantId),
  }
}

function isWorkflowAvailableForAgent(input: {
  tenantId: number
  userId: number
  agentId: number
  workflowName: string
}): boolean {
  const workflow = getClawWorkflow({
    tenantId: input.tenantId,
    userId: input.userId,
    name: input.workflowName,
    agentId: input.agentId,
  })
  if (!workflow) return false
  if (workflow.source === 'user') return true
  return workflow.agentIds.includes(input.agentId)
}

function hasAgentWorkflowSetting(input: {
  tenantId: number
  userId: number
  agentId: number
  workflowName: string
}): boolean {
  return !!getClawWorkflowStore().agentWorkflowSetting.get(
    input.tenantId,
    input.userId,
    input.agentId,
    input.workflowName
  )
}

function isExternalToolAgent(agentId: number): boolean {
  return agentManager.get(agentId)?.agentType === 'externalTool'
}

function formatSettingRecord(
  workflow: ReturnType<typeof listClawWorkflows>[number],
  setting: any
) {
  const defaultAgentFillInputs = getDefaultAgentFillInputs(workflow)
  const inputSchema = extractUserWorkflowInputSchema(workflow.data)
  return {
    workflowId: workflow.id ?? 0,
    workflowName: workflow.name,
    workflowTitle: workflow.title,
    workflowDescription: workflow.description,
    source: workflow.source,
    kind: workflow.kind,
    readonly: workflow.readonly,
    callable: workflow.callable,
    continuationOnly: workflow.continuationOnly,
    inputSchema,
    models: workflow.models ?? {},
    data: workflow.data ?? null,
    enable: setting ? Boolean(setting.enable) : workflow.enable,
    presetInputs: setting?.presetInputs ?? {},
    lockedInputs: setting?.lockedInputs ?? [],
    agentFillInputs: [
      ...new Set([
        ...(setting?.agentFillInputs ?? []),
        ...defaultAgentFillInputs,
      ]),
    ],
    modelOverrides: setting?.modelOverrides ?? {},
  }
}

function getDefaultAgentFillInputs(
  workflow: ReturnType<typeof listClawWorkflows>[number]
): string[] {
  return extractUserWorkflowInputSchema(workflow.data)
    .filter((field) => field.agentFill === true)
    .map((field) => field.name)
}

/**
 * @Api /api/claw/agentWorkflowSetting/list
 * @Summary List agent workflow settings
 * @BodyParam agentId number Agent ID
 * @ReturnDataExample {"records":[{"workflowName":"programer.coder","enable":true,"presetInputs":{}}]}
 */
router.post(
  '/claw/agentWorkflowSetting/list',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { agentId } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return success(res, { records: [] })
    }
    ensureAgentBuiltinWorkflowSettings({
      tenantId,
      userId,
      agentId: Number(agentId),
    })
    const settingMap = new Map(
      getClawWorkflowStore()
        .agentWorkflowSetting.list(tenantId, userId, Number(agentId))
        .map((row) => [row.workflow_name, row])
    )
    const workflows = listClawWorkflows({
      tenantId,
      userId,
      agentId: Number(agentId),
    })
    const records = workflows
      .filter((workflow) => settingMap.has(workflow.name))
      .map((workflow) =>
        formatSettingRecord(workflow, settingMap.get(workflow.name))
      )
    return success(res, { records })
  })
)

/**
 * @Api /api/claw/agentWorkflowSetting/available
 * @Summary List workflows that can be added to an agent
 * @BodyParam agentId number Agent ID
 * @ReturnDataExample {"records":[{"workflowName":"writer.main","workflowTitle":"写作"}]}
 */
router.post(
  '/claw/agentWorkflowSetting/available',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { agentId } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return success(res, { records: [] })
    }
    ensureAgentBuiltinWorkflowSettings({
      tenantId,
      userId,
      agentId: Number(agentId),
    })
    const settingNames = new Set(
      getClawWorkflowStore()
        .agentWorkflowSetting.list(tenantId, userId, Number(agentId))
        .map((row) => row.workflow_name)
    )
    const records = listClawWorkflows({
      tenantId,
      userId,
    })
      .filter(
        (workflow) =>
          workflow.source === 'user' && !settingNames.has(workflow.name)
      )
      .map((workflow) => formatSettingRecord(workflow, null))
    return success(res, { records })
  })
)

/**
 * @Api /api/claw/agentWorkflowSetting/add
 * @Summary Add existing workflow to an agent
 * @BodyParam agentId number Agent ID
 * @BodyParam workflowName? string Workflow name
 * @BodyParam workflowNames? string[] Workflow names
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentWorkflowSetting/add',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { agentId, workflowName, workflowNames } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.externalAgentBuiltinFeatureUnsupported')
      )
    }
    const names = [
      ...(Array.isArray(workflowNames) ? workflowNames : []),
      ...(workflowName ? [workflowName] : []),
    ]
      .map((item) => String(item ?? '').trim())
      .filter(Boolean)
    const uniqueNames = [...new Set(names)]
    if (uniqueNames.length === 0)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    for (const name of uniqueNames) {
      const workflow = getClawWorkflow({
        tenantId,
        userId,
        name,
        agentId: Number(agentId),
      })
      if (
        !workflow ||
        !isWorkflowAvailableForAgent({
          tenantId,
          userId,
          agentId: Number(agentId),
          workflowName: name,
        })
      ) {
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.workflowNotFound')
        )
      }
      if (
        hasAgentWorkflowSetting({
          tenantId,
          userId,
          agentId: Number(agentId),
          workflowName: name,
        })
      ) {
        continue
      }
      getClawWorkflowStore().agentWorkflowSetting.upsert({
        tenantId,
        userId,
        agentId: Number(agentId),
        workflowName: name,
        enable: true,
        presetInputs: {},
        lockedInputs: [],
        agentFillInputs: getDefaultAgentFillInputs(workflow),
        modelOverrides: {},
      })
    }
    return success(res, { success: true })
  })
)

/**
 * @Api /api/claw/agentWorkflowSetting/edit
 * @Summary Edit agent workflow setting
 * @BodyParam agentId number Agent ID
 * @BodyParam workflowName string Workflow name
 * @BodyParam enable? boolean Enabled
 * @BodyParam presetInputs? object Preset inputs
 * @BodyParam agentFillInputs? string[] Input names filled by agent
 * @BodyParam modelOverrides? object Model overrides
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentWorkflowSetting/edit',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const {
      agentId,
      workflowName,
      enable,
      presetInputs,
      lockedInputs,
      agentFillInputs,
      modelOverrides,
    } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.externalAgentBuiltinFeatureUnsupported')
      )
    }
    ensureAgentBuiltinWorkflowSettings({
      tenantId,
      userId,
      agentId: Number(agentId),
    })
    if (!String(workflowName ?? '').trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    const workflow = getClawWorkflow({
      tenantId,
      userId,
      name: String(workflowName),
      agentId: Number(agentId),
    })
    if (!workflow)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    if (
      !isWorkflowAvailableForAgent({
        tenantId,
        userId,
        agentId: Number(agentId),
        workflowName: workflow.name,
      })
    ) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    }
    if (
      !hasAgentWorkflowSetting({
        tenantId,
        userId,
        agentId: Number(agentId),
        workflowName: workflow.name,
      })
    ) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    }
    const existing = getClawWorkflowStore().agentWorkflowSetting.get(
      tenantId,
      userId,
      Number(agentId),
      workflow.name
    )
    getClawWorkflowStore().agentWorkflowSetting.upsert({
      tenantId,
      userId,
      agentId: Number(agentId),
      workflowName: String(workflowName),
      enable:
        enable === undefined
          ? Boolean(existing?.enable ?? true)
          : Boolean(enable),
      presetInputs:
        presetInputs && typeof presetInputs === 'object'
          ? presetInputs
          : (existing?.presetInputs ?? {}),
      lockedInputs: Array.isArray(lockedInputs)
        ? lockedInputs.map(String)
        : (existing?.lockedInputs ?? []),
      agentFillInputs: Array.isArray(agentFillInputs)
        ? agentFillInputs.map(String)
        : (existing?.agentFillInputs ?? getDefaultAgentFillInputs(workflow)),
      modelOverrides:
        modelOverrides && typeof modelOverrides === 'object'
          ? modelOverrides
          : (existing?.modelOverrides ?? {}),
    })
    return success(res, { success: true })
  })
)

/**
 * @Api /api/claw/agentWorkflowSetting/delete
 * @Summary Remove a user workflow setting from an agent
 * @BodyParam agentId number Agent ID
 * @BodyParam workflowName string Workflow name
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/agentWorkflowSetting/delete',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { agentId, workflowName } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.externalAgentBuiltinFeatureUnsupported')
      )
    }
    const name = String(workflowName ?? '').trim()
    if (!name)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    const workflow = getClawWorkflow({
      tenantId,
      userId,
      name,
      agentId: Number(agentId),
    })
    if (!workflow)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    if (workflow.source !== 'user')
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowReadonly'))
    getClawWorkflowStore().agentWorkflowSetting.delete({
      tenantId,
      userId,
      agentId: Number(agentId),
      workflowName: workflow.name,
    })
    return success(res, { success: true })
  })
)

/**
 * @Api /api/claw/agentWorkflowSetting/testRun
 * @Summary Test run workflow with agent setting
 * @BodyParam agentId number Agent ID
 * @BodyParam workflowName string Workflow name
 * @BodyParam inputs? object Runtime inputs
 * @ReturnDataExample {"logId":1,"status":"running","summary":"workflow started"}
 */
router.post(
  '/claw/agentWorkflowSetting/testRun',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { agentId, workflowName, inputs } = req.body ?? {}
    if (!agentId)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.agentIdRequired'))
    if (isExternalToolAgent(Number(agentId))) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.externalAgentBuiltinFeatureUnsupported')
      )
    }
    if (!String(workflowName ?? '').trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    try {
      const result = await runClawWorkflow({
        tenantId,
        userId,
        agentId: Number(agentId),
        workflowName: String(workflowName),
        inputs: inputs && typeof inputs === 'object' ? inputs : {},
      })
      return success(res, result)
    } catch (err) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        String((err as Error).message)
      )
    }
  })
)

export default router
