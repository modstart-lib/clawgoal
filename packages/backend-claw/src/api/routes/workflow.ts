import { Router, type Router as ExpressRouter } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { workflowCheck } from '../../../../backend/src/workflow/engine.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { listMcpTools } from '../../workflow/nodes/McpToolsCall/client.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { getLocale, useI18n } from '../../locale/index.js'
import {
  cancelClawWorkflow,
  getClawWorkflow,
  listClawWorkflows,
  resumeClawWorkflow,
  runClawWorkflow,
} from '../../kernel/clawWorkflowService.js'
import { extractUserWorkflowInputSchema } from '../../kernel/workflowInputSchema.js'
import { getClawWorkflowStore } from '../../storage/workflowStore.js'
import type { ClawWorkflowRecord } from '../../kernel/workflowCatalog.js'

const router: ExpressRouter = Router()

function getAuth(req: unknown) {
  const r = req as AuthRequest
  return {
    userId: r.user.userId,
    tenantId: Number(r.user.tenantId),
  }
}

/**
 * Ensure the workflow data contains exactly one Start node.
 * If no Start node exists, prepend a default one.
 */
function cloneStartFields(fields: unknown): any[] {
  return Array.isArray(fields) ? fields.map((field) => ({ ...field })) : []
}

function ensureStartNode(data: unknown, inputSchema?: unknown): any {
  const startFields = cloneStartFields(inputSchema)
  if (!data || typeof data !== 'object') {
    return {
      status: 'idle',
      nodes: [
        {
          id: 'start',
          type: 'Start',
          x: 120,
          y: 120,
          properties: {
            width: 220,
            height: 80,
            title: '开始',
            icon: '',
            status: 'idle',
            inputFields: cloneStartFields(startFields),
            outputFields: cloneStartFields(startFields),
            inputs: [],
            outputs: [{ id: 'out', type: 'right' }],
            data: { inputFields: cloneStartFields(startFields) },
          },
        },
      ],
      edges: [],
      viewPositionX: 0,
      viewPositionY: 0,
      viewScale: 1,
    }
  }
  const obj = data as Record<string, unknown>
  const nodes = Array.isArray(obj.nodes) ? (obj.nodes as any[]) : []
  const start = nodes.find((n: any) => n.type === 'Start')
  if (start) {
    if (
      startFields.length > 0 &&
      extractUserWorkflowInputSchema(data).length === 0
    ) {
      start.properties = {
        ...(start.properties ?? {}),
        inputFields: cloneStartFields(startFields),
        outputFields: cloneStartFields(startFields),
        data: {
          ...(start.properties?.data ?? {}),
          inputFields: cloneStartFields(startFields),
        },
      }
    }
    return data
  }
  return {
    ...obj,
    nodes: [
      {
        id: 'start',
        type: 'Start',
        x: 120,
        y: 120,
        properties: {
          width: 220,
          height: 80,
          title: '开始',
          icon: '',
          status: 'idle',
          inputFields: cloneStartFields(startFields),
          outputFields: cloneStartFields(startFields),
          inputs: [],
          outputs: [{ id: 'out', type: 'right' }],
          data: { inputFields: cloneStartFields(startFields) },
        },
      },
      ...nodes,
    ],
  }
}

function formatWorkflow(record: ClawWorkflowRecord | null) {
  if (!record) return null
  return {
    id: record.id ?? 0,
    name: record.name,
    title: record.title,
    description: record.description,
    source: record.source,
    kind: record.kind,
    roleName: record.roleName ?? '',
    roleWorkflowKey: record.roleWorkflowKey ?? '',
    readonly: record.readonly,
    callable: record.callable,
    continuationOnly: record.continuationOnly,
    inputSchema: extractUserWorkflowInputSchema(record.data),
    outputSchema: record.outputSchema,
    agentIds: record.agentIds,
    enable: record.enable,
    models: record.models ?? {},
    data: record.data ?? {},
    hookEnable: record.hookEnable ?? false,
    hookToken: record.hookToken ?? '',
    createdAt: record.createdAt ?? '',
    updatedAt: record.updatedAt ?? '',
  }
}

function isWorkflowNameExists(input: {
  tenantId: number
  userId: number
  name: string
  excludeId?: number
}) {
  const store = getClawWorkflowStore()
  const existed =
    store.workflow.getByName(input.name, input.tenantId, input.userId) ??
    store.workflow.getByTitle(input.name, input.tenantId, input.userId)
  return !!existed && existed.id !== input.excludeId
}

/**
 * @Api /api/claw/workflow/mcpTools/list
 * @Summary List tools from an MCP endpoint
 * @BodyParam serverUrl string MCP server URL
 * @BodyParam authorization? object MCP authorization config
 * @ReturnDataExample {"tools":[{"name":"search","description":"Search","inputSchema":{"type":"object","properties":{"query":{"type":"string"}}}}]}
 */
router.post(
  '/claw/workflow/mcpTools/list',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { serverUrl, authorization } = req.body ?? {}
    if (!String(serverUrl ?? '').trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowMcpServerUrlRequired')
      )
    try {
      const tools = await listMcpTools({
        serverUrl: String(serverUrl),
        authorization:
          authorization && typeof authorization === 'object'
            ? authorization
            : undefined,
      })
      return success(res, { tools })
    } catch (err) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        String((err as Error).message)
      )
    }
  })
)

/**
 * @Api /api/claw/workflow/list
 * @Summary List Claw workflows
 * @BodyParam agentId? number Agent ID
 * @BodyParam callableOnly? boolean Only callable workflows
 * @BodyParam source? string builtin | user
 * @ReturnDataExample {"records":[{"id":1,"name":"videoCompress","title":"视频压缩","source":"user"}]}
 */
router.post(
  '/claw/workflow/list',
  apiHandler(async (req, res) => {
    const { userId, tenantId } = getAuth(req)
    const { agentId, callableOnly, source } = req.body ?? {}
    const records = listClawWorkflows({
      tenantId,
      userId,
      agentId: agentId ? Number(agentId) : undefined,
      callableOnly: Boolean(callableOnly),
    })
      .filter((record) => {
        if (source === 'builtin') return record.source === 'builtin'
        if (source === 'user') return record.source === 'user'
        return true
      })
      .map(formatWorkflow)
    return success(res, { records })
  })
)

/**
 * @Api /api/claw/workflow/get
 * @Summary Get Claw workflow detail
 * @BodyParam id? number Workflow ID
 * @BodyParam name? string Workflow name
 * @BodyParam agentId? number Agent ID for builtin workflow lookup
 * @ReturnDataExample {"record":{"id":1,"name":"videoCompress","data":{}}}
 */
router.post(
  '/claw/workflow/get',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { userId, tenantId } = getAuth(req)
    const { id, name, agentId } = req.body ?? {}
    if (!id && !name)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowIdRequired')
      )
    const record = getClawWorkflow({
      tenantId,
      userId,
      id: id ? Number(id) : undefined,
      name: name ? String(name) : undefined,
      agentId: agentId ? Number(agentId) : undefined,
    })
    if (!record)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    return success(res, { record: formatWorkflow(record) })
  })
)

/**
 * @Api /api/claw/workflow/add
 * @Summary Add user workflow
 * @BodyParam title string Workflow title and unique identifier
 * @BodyParam description? string Workflow description
 * @BodyParam inputSchema? array Input schema
 * @BodyParam outputSchema? array Output schema
 * @BodyParam agentIds? number[] Authorized agents
 * @BodyParam enable? boolean Enabled
 * @BodyParam models? object Workflow model slots
 * @BodyParam data? object Workflow data
 * @ReturnDataExample {"record":{"id":1,"name":"videoCompress","title":"视频压缩"}}
 */
router.post(
  '/claw/workflow/add',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { userId, tenantId } = getAuth(req)
    const {
      title,
      description,
      inputSchema,
      outputSchema,
      agentIds,
      enable,
      models,
      data,
    } = req.body ?? {}
    const workflowTitle = String(title ?? req.body?.name ?? '').trim()
    if (!workflowTitle)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    if (isWorkflowNameExists({ tenantId, userId, name: workflowTitle }))
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameExists')
      )
    const store = getClawWorkflowStore()
    const workflowData = ensureStartNode(data, inputSchema)
    const id = store.workflow.add(tenantId, userId, {
      name: workflowTitle,
      title: workflowTitle,
      description: description ? String(description) : '',
      inputSchema: [],
      outputSchema: Array.isArray(outputSchema) ? outputSchema : [],
      agentIds: Array.isArray(agentIds) ? agentIds.map(Number) : [],
      enable: enable === undefined ? true : Boolean(enable),
      models: models && typeof models === 'object' ? models : {},
      data: workflowData,
    })
    return success(res, {
      record: formatWorkflow(getClawWorkflow({ tenantId, userId, id })),
    })
  })
)

/**
 * @Api /api/claw/workflow/edit
 * @Summary Edit user workflow
 * @BodyParam id number Workflow ID
 * @BodyParam title? string Workflow title and unique identifier
 * @BodyParam description? string Workflow description
 * @BodyParam inputSchema? array Input schema
 * @BodyParam outputSchema? array Output schema
 * @BodyParam agentIds? number[] Authorized agents
 * @BodyParam enable? boolean Enabled
 * @BodyParam models? object Workflow model slots
 * @BodyParam data? object Workflow data
 * @ReturnDataExample {"record":{"id":1,"name":"videoCompress","title":"视频压缩"}}
 */
router.post(
  '/claw/workflow/edit',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id, name, agentId } = req.body ?? {}
    if (!id && !name)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    const record = getClawWorkflow({
      tenantId,
      userId,
      id: id ? Number(id) : undefined,
      name: name ? String(name) : undefined,
      agentId: agentId ? Number(agentId) : undefined,
    })
    if (!record)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    if (record.readonly)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowReadonly'))
    if (req.body.title !== undefined || req.body.name !== undefined) {
      const workflowName = String(req.body.title ?? req.body.name ?? '').trim()
      if (!workflowName)
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.workflowNameRequired')
        )
      if (
        isWorkflowNameExists({
          tenantId,
          userId,
          name: workflowName,
          excludeId: record.id,
        })
      )
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.workflowNameExists')
        )
      req.body.name = workflowName
      req.body.title = workflowName
    }

    // Validate exactly one Start node when data is being updated
    if (req.body.data !== undefined) {
      const wfData = req.body.data
      const nodes = Array.isArray(wfData?.nodes) ? wfData.nodes : []
      const startNodes = nodes.filter((n: any) => n.type === 'Start')
      if (startNodes.length === 0)
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.workflowStartNodeRequired')
        )
      if (startNodes.length > 1)
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.workflowStartNodeMultiple')
        )
    }
    const nextWorkflowData =
      req.body.data !== undefined
        ? ensureStartNode(req.body.data, req.body.inputSchema)
        : undefined

    const updates: Parameters<
      ReturnType<typeof getClawWorkflowStore>['workflow']['edit']
    >[2] = {}
    for (const key of [
      'name',
      'title',
      'description',
      'outputSchema',
      'agentIds',
      'enable',
      'models',
      'data',
      'hookEnable',
      'hookToken',
    ] as const) {
      if (req.body[key] !== undefined) {
        ;(updates as Record<string, unknown>)[key] =
          key === 'agentIds' && Array.isArray(req.body[key])
            ? req.body[key].map(Number)
            : req.body[key]
      }
    }
    if (nextWorkflowData !== undefined) {
      updates.data = nextWorkflowData
      updates.inputSchema = []
    } else if (req.body.inputSchema !== undefined) {
      updates.data = ensureStartNode(record.data, req.body.inputSchema)
      updates.inputSchema = []
    }
    if (!id) return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    getClawWorkflowStore().workflow.edit(Number(id), tenantId, updates)
    return success(res, {
      record: formatWorkflow(
        getClawWorkflow({ tenantId, userId, id: Number(id) })
      ),
    })
  })
)

/**
 * @Api /api/claw/workflow/delete
 * @Summary Delete user workflow
 * @BodyParam id number Workflow ID
 * @ReturnDataExample {}
 */
router.post(
  '/claw/workflow/delete',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id } = req.body ?? {}
    if (!id) return error(res, ResponseCodes.DEFAULT_ERROR, t('idRequired'))
    const record = getClawWorkflow({ tenantId, userId, id: Number(id) })
    if (!record)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    if (record.readonly)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowReadonly'))
    getClawWorkflowStore().workflow.delete(Number(id), tenantId)
    return success(res, {})
  })
)

/**
 * @Api /api/claw/workflow/check
 * @Summary Check workflow data
 * @BodyParam data object Workflow data
 * @ReturnDataExample {"valid":true,"errors":[]}
 */
router.post(
  '/claw/workflow/check',
  apiHandler(async (req, res) => {
    const { data } = req.body ?? {}
    const result = await workflowCheck(data ?? {}, getLocale(req))
    return success(res, result)
  })
)

/**
 * @Api /api/claw/workflow/run
 * @Summary Run workflow
 * @BodyParam id? number Workflow ID
 * @BodyParam name? string Workflow name
 * @BodyParam inputs? object Workflow inputs
 * @BodyParam sessionId? number Session ID
 * @BodyParam taskId? number Task ID
 * @BodyParam agentId? number Agent ID
 * @BodyParam stopNodeId? string Optional node ID to stop after upstream execution
 * @ReturnDataExample {"logId":1,"status":"running","summary":"workflow started"}
 */
router.post(
  '/claw/workflow/run',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id, name, inputs, sessionId, taskId, agentId, stopNodeId, logId } =
      req.body ?? {}
    if (!id && !name)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowIdRequired')
      )
    try {
      const result = await runClawWorkflow({
        tenantId,
        userId,
        id: id ? Number(id) : undefined,
        workflowName: name ? String(name) : undefined,
        inputs: inputs && typeof inputs === 'object' ? inputs : {},
        sessionId: sessionId ? Number(sessionId) : undefined,
        taskId: taskId ? Number(taskId) : undefined,
        agentId: agentId ? Number(agentId) : undefined,
        stopNodeId: stopNodeId ? String(stopNodeId) : undefined,
        logId: logId ? Number(logId) : undefined,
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

/**
 * @Api /api/claw/workflow/cancel
 * @Summary Cancel running workflow
 * @BodyParam logId number Workflow log ID
 * @ReturnDataExample {"cancelled":true}
 */
router.post(
  '/claw/workflow/cancel',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { logId } = req.body ?? {}
    if (!logId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogIdRequired')
      )
    return success(res, { cancelled: cancelClawWorkflow(Number(logId)) })
  })
)

/**
 * @Api /api/claw/workflow/resume
 * @Summary Resume paused workflow
 * @BodyParam logId number Workflow log ID
 * @BodyParam choice string Asks node selected choice
 * @ReturnDataExample {"logId":1}
 */
router.post(
  '/claw/workflow/resume',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { logId, choice } = req.body ?? {}
    if (!logId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowLogIdRequired')
      )
    if (!choice)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowChoiceRequired')
      )
    try {
      const resumedLogId = await resumeClawWorkflow({
        tenantId,
        userId,
        logId: Number(logId),
        choice: String(choice),
      })
      return success(res, { logId: resumedLogId })
    } catch (err) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        String((err as Error).message)
      )
    }
  })
)

/**
 * @Api /api/claw/workflow/copy
 * @Summary Copy workflow as user workflow
 * @BodyParam id? number Workflow ID
 * @BodyParam name? string Workflow name
 * @BodyParam agentId? number Agent ID for builtin workflow lookup
 * @BodyParam newName string New workflow name
 * @BodyParam newTitle string New workflow title
 * @ReturnDataExample {"record":{"id":2,"name":"copiedWorkflow"}}
 */
router.post(
  '/claw/workflow/copy',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { tenantId, userId } = getAuth(req)
    const { id, name, agentId, newName, newTitle } = req.body ?? {}
    const source = getClawWorkflow({
      tenantId,
      userId,
      id: id ? Number(id) : undefined,
      name: name ? String(name) : undefined,
      agentId: agentId ? Number(agentId) : undefined,
    })
    if (!source)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.workflowNotFound'))
    if (!String(newName ?? '').trim())
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.workflowNameRequired')
      )
    const nextId = getClawWorkflowStore().workflow.add(tenantId, userId, {
      name: String(newName).trim(),
      title: String(newTitle || source.title).trim(),
      description: source.description,
      inputSchema: [],
      outputSchema: source.outputSchema,
      agentIds: source.agentIds,
      enable: source.enable,
      models: source.models ?? {},
      data: safeJsonParse(
        JSON.stringify(source.data ?? {}),
        {},
        'claw.workflow.copy'
      ),
    })
    return success(res, {
      record: formatWorkflow(getClawWorkflow({ tenantId, userId, id: nextId })),
    })
  })
)

export default router
