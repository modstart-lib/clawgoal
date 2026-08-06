import { workflowCheck } from '../../../backend/src/workflow/engine.js'
import {
  cancelExecution,
  startExecution,
} from '../../../backend/src/workflow/runner.js'
import type {
  WorkflowData,
  WorkflowStatus,
} from '../../../backend/src/workflow/type.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { clawMessage } from '../types/index.js'
import { eventBus } from '../event/eventBus.js'
import { createLogger } from './logger.js'
import type { AgentMessageContent } from '../storage/store/types.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { useClawWorkflowWebSocket } from '../websocket/workflow.js'
import { handleAgentTurn } from './agentTurnService.js'
import type { WorkflowPausedContext } from './sessionWorkflow.js'
import {
  findWorkflowByName,
  listWorkflowCatalog,
  type ClawWorkflowRecord,
} from './workflowCatalog.js'
import { getActiveWorkflowExecuteToolCallId } from './workflowExecuteTracker.js'
import { extractUserWorkflowInputSchema } from './workflowInputSchema.js'

type WorkflowStore = ReturnType<typeof getClawWorkflowStore>
type WorkflowRow = NonNullable<ReturnType<WorkflowStore['workflow']['get']>>
const logger = createLogger('claw-workflow-service')
const CHAT_OUTPUTS_KEY = '__chatOutputs'

type WorkflowResumeFrom = WorkflowPausedContext & {
  workflowData?: WorkflowData
}

function normalizeWorkflowModel(
  model: unknown
): Record<string, unknown> | null {
  if (!model) return null
  if (typeof model === 'string') return { name: model }
  if (typeof model !== 'object') return null
  return model as Record<string, unknown>
}

function getNodeModelSlot(node: any): string {
  return String(
    node?.properties?.modelSlot ??
      node?.properties?.data?.modelSlot ??
      node?.id ??
      'default'
  )
}

function applyWorkflowModelsToNodes(
  data: WorkflowData,
  models?: Record<string, unknown>
): WorkflowData {
  const nodes = Array.isArray(data.nodes) ? data.nodes : []
  if (!models || typeof models !== 'object') return data
  for (const node of nodes as any[]) {
    if (node.type !== 'LLM' && node.type !== 'SmartRouter') continue
    const slot = getNodeModelSlot(node)
    const model = normalizeWorkflowModel(models[slot] ?? models.default)
    if (!model) continue
    node.properties = node.properties ?? {}
    node.properties.data = {
      ...(node.properties.data ?? {}),
      modelSlot: slot,
      ...(typeof model.name === 'string' || Array.isArray(model.name)
        ? { model: model.name }
        : {}),
      ...(typeof model.temperature === 'number'
        ? { temperature: model.temperature }
        : {}),
      ...(typeof model.maxTokens === 'number'
        ? { maxTokens: model.maxTokens }
        : {}),
      ...(typeof model.systemPrompt === 'string'
        ? { systemPrompt: model.systemPrompt }
        : {}),
    }
  }
  return data
}

function getDefaultAgentFillInputs(workflow: ClawWorkflowRecord): string[] {
  return extractUserWorkflowInputSchema(workflow.data)
    .filter((field) => field.agentFill === true)
    .map((field) => field.name)
}

function findPausedAsksNode(data: WorkflowData): any | null {
  return (
    ((Array.isArray(data.nodes) ? data.nodes : []) as any[]).find(
      (node) => node.type === 'Asks' && node.properties?.status === 'pause'
    ) ?? null
  )
}

function emitAsksMessage(input: {
  tenantId: number
  userId: number
  agentId?: number
  sessionId?: number
  chatId?: number
  taskId?: number
  logId: number
  node: any
}) {
  if (!input.agentId || !input.sessionId) return
  const options = Array.isArray(input.node.properties?.runData?.options)
    ? input.node.properties.runData.options
    : input.node.properties?.data?.options
  const normalizedOptions = Array.isArray(options)
    ? options
        .map((item: any, index: number) => ({
          label: String(item?.label ?? item ?? '').trim(),
          value: String(item?.id ?? item?.value ?? index),
        }))
        .filter((item) => item.label)
    : []
  if (normalizedOptions.length === 0) return
  const question = String(
    input.node.properties?.data?.question ||
      input.node.properties?.title ||
      '请选择操作'
  )
  const asks = [
    {
      id: `workflow:${input.logId}:${input.node.id}`,
      question,
      options: normalizedOptions,
    },
  ]
  const dbContent: AgentMessageContent = {
    role: 'assistant',
    text: '',
    asks,
    workflow: {
      name: '',
      title: '',
      status: 'paused',
      logId: input.logId,
      summary: question,
    },
    source: 'web',
    timestamp: String(Date.now()),
  }
  eventBus.emit('claw:message:outgoing', {
    agentId: input.agentId,
    chatId: input.chatId ?? input.agentId,
    content: clawMessage.text(''),
    userId: input.userId,
    channelId: 0,
    source: 'web',
    sessionId: input.sessionId,
    msgId: `workflow:${input.logId}:${input.node.id}`,
    dbContent,
    agentContext: {
      logger,
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      ...(input.taskId ? { taskId: input.taskId } : {}),
    },
  })
}

function emitChatOutputMessages(input: {
  tenantId: number
  userId: number
  agentId?: number
  sessionId?: number
  chatId?: number
  taskId?: number
  sharedContext: Record<string, any>
}) {
  if (!input.agentId || !input.sessionId) return
  const chatOutputs = Array.isArray(input.sharedContext[CHAT_OUTPUTS_KEY])
    ? input.sharedContext[CHAT_OUTPUTS_KEY].filter(
        (item: unknown) => item && typeof item === 'object'
      )
    : []
  for (const output of chatOutputs) {
    const item = output as {
      text?: string
      images?: string[]
      files?: string[]
    }
    const dbContent: AgentMessageContent = {
      role: 'assistant',
      text: item.text,
      images: item.images,
      files: item.files,
      source: 'web',
      timestamp: String(Date.now()),
    }
    eventBus.emit('claw:message:outgoing', {
      agentId: input.agentId,
      chatId: input.chatId ?? input.agentId,
      content: clawMessage.text(item.text ?? ''),
      userId: input.userId,
      channelId: 0,
      source: 'web',
      sessionId: input.sessionId,
      dbContent,
      agentContext: {
        logger,
        tenantId: input.tenantId,
        userId: input.userId,
        agentId: input.agentId,
        sessionId: input.sessionId,
        chatId: input.chatId,
        channelId: 0,
        source: 'web',
        ...(input.taskId ? { taskId: input.taskId } : {}),
      },
    })
  }
}

function formatWorkflowLogLine(event: Record<string, unknown>): string {
  const level = String(event.level ?? 'info').toUpperCase()
  const message =
    typeof event.message === 'string'
      ? event.message
      : JSON.stringify(event.message ?? '')
  return `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [${level}] ${message}\n`
}

function appendWorkflowLogLine(logId: number, event: Record<string, unknown>) {
  const line = formatWorkflowLogLine(event)
  getClawWorkflowStore().workflowLog.appendLog(logId, line)
  return line
}

function getWorkflowNodeTitle(data: WorkflowData, nodeId: unknown): string {
  const node = data.nodes.find((item) => item.id === nodeId)
  return String(node?.properties?.title || node?.type || nodeId || 'node')
}

function appendWorkflowEventLog(
  logId: number,
  data: WorkflowData,
  event: Record<string, any>
) {
  if (event.type === 'workflowLog') {
    event.content = appendWorkflowLogLine(logId, event)
    return
  }
  if (event.type === 'nodeStart') {
    appendWorkflowLogLine(logId, {
      level: 'info',
      message: `节点开始：${getWorkflowNodeTitle(data, event.nodeId)}`,
    })
    return
  }
  if (event.type === 'nodeFinish') {
    appendWorkflowLogLine(logId, {
      level: 'info',
      message: `节点完成：${getWorkflowNodeTitle(data, event.nodeId)}`,
    })
    return
  }
  if (event.type === 'nodeStatusChange' && event.status === 'failed') {
    appendWorkflowLogLine(logId, {
      level: 'error',
      message: `节点失败：${getWorkflowNodeTitle(data, event.nodeId)}${event.statusMsg ? `：${event.statusMsg}` : ''}`,
    })
    return
  }
  if (event.type === 'workflowStatusChange' && event.status === 'pause') {
    appendWorkflowLogLine(logId, {
      level: 'warn',
      message: `工作流已暂停${event.statusMsg ? `：${event.statusMsg}` : ''}`,
    })
  }
}

function dbWorkflowToRecord(
  row: WorkflowRow | null
): ClawWorkflowRecord | null {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    description: row.description,
    source: row.source as 'builtin' | 'user' | 'system',
    kind: row.kind as 'agentWorkflow' | 'userWorkflow',
    roleName: row.role_name ?? undefined,
    roleWorkflowKey: row.workflow_key ?? undefined,
    readonly: Boolean(row.readonly),
    callable: Boolean(row.callable),
    continuationOnly: Boolean(row.continuation_only),
    outputSchema: row.outputSchema,
    agentIds: row.agentIds,
    enable: Boolean(row.enable),
    models: row.models ?? {},
    data: row.data,
    hookEnable: Boolean(row.hook_enable),
    hookToken: row.hook_token ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listClawWorkflows(input: {
  tenantId: number
  userId: number
  agentId?: number
  callableOnly?: boolean
}): ClawWorkflowRecord[] {
  const store = getClawWorkflowStore()
  const builtin = listWorkflowCatalog({
    agentId: input.agentId,
    callableOnly: input.callableOnly,
  })
  const userRecords = store.workflow
    .list(input.tenantId, input.userId)
    .map(dbWorkflowToRecord)
    .filter((item): item is ClawWorkflowRecord => !!item)
    .filter((item) => {
      if (
        input.callableOnly &&
        (!item.callable || item.continuationOnly || !item.enable)
      )
        return false
      if (
        input.agentId &&
        item.agentIds.length > 0 &&
        !item.agentIds.includes(input.agentId) &&
        !store.agentWorkflowSetting.get(
          input.tenantId,
          input.userId,
          input.agentId,
          item.name
        )
      )
        return false
      return true
    })
  return [...builtin, ...userRecords]
}

export function ensureAgentBuiltinWorkflowSettings(input: {
  tenantId: number
  userId: number
  agentId: number
}): void {
  const store = getClawWorkflowStore()
  const settingNames = new Set(
    store.agentWorkflowSetting
      .list(input.tenantId, input.userId, input.agentId)
      .map((row) => row.workflow_name)
  )
  for (const workflow of listWorkflowCatalog({ agentId: input.agentId })) {
    if (workflow.kind !== 'agentWorkflow') continue
    if (settingNames.has(workflow.name)) continue
    store.agentWorkflowSetting.upsert({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      workflowName: workflow.name,
      enable: true,
      presetInputs: {},
      lockedInputs: [],
      agentFillInputs: getDefaultAgentFillInputs(workflow),
      modelOverrides: {},
    })
  }
}

export function getClawWorkflow(input: {
  tenantId: number
  userId: number
  id?: number
  name?: string
  agentId?: number
}): ClawWorkflowRecord | null {
  if (input.id) {
    return dbWorkflowToRecord(
      getClawWorkflowStore().workflow.get(input.id, input.tenantId)
    )
  }
  if (!input.name) return null
  return (
    findWorkflowByName(input.name, input.agentId) ??
    dbWorkflowToRecord(
      getClawWorkflowStore().workflow.getByName(
        input.name,
        input.tenantId,
        input.userId
      )
    ) ??
    dbWorkflowToRecord(
      getClawWorkflowStore().workflow.getByTitle(
        input.name,
        input.tenantId,
        input.userId
      )
    ) ??
    null
  )
}

function applyInputsToStartNode(
  data: WorkflowData,
  inputs: Record<string, unknown>
): WorkflowData {
  const cloned = safeJsonParse(
    JSON.stringify(data),
    {} as WorkflowData,
    'claw.workflow.clone'
  )
  const start = cloned.nodes?.find((node) => node.type === 'Start')
  if (!start) return cloned
  const inputFields = Array.isArray(start.properties?.inputFields)
    ? start.properties.inputFields
    : Array.isArray(start.properties?.data?.inputFields)
      ? start.properties.data.inputFields
      : []
  for (const field of inputFields) {
    if (
      field?.name &&
      field.value === undefined &&
      field.defaultValue !== undefined
    ) {
      field.value = field.defaultValue
    }
    if (
      field?.name &&
      Object.prototype.hasOwnProperty.call(inputs, field.name)
    ) {
      field.value = inputs[field.name]
    }
  }
  start.properties.inputFields = inputFields
  start.properties.runInputs = inputFields.reduce(
    (result: Record<string, unknown>, field: any) => {
      if (field?.name && field.value !== undefined) {
        result[field.name] = field.value
      }
      return result
    },
    {}
  )
  start.properties.outputFields = Array.isArray(start.properties?.outputFields)
    ? start.properties.outputFields
    : []
  start.properties.data = { ...(start.properties.data ?? {}) }
  return cloned
}

export function mergeWorkflowInputs(input: {
  tenantId: number
  userId: number
  agentId?: number
  workflowName: string
  inputs?: Record<string, unknown>
}): Record<string, unknown> {
  const requestInputs = input.inputs ?? {}
  const systemInputKeys = [
    'sourceWorkflowLogId',
    'asksChoice',
    'reviewChoice',
    'retryFromRejected',
  ]
  if (!input.agentId) return requestInputs
  const setting = getClawWorkflowStore().agentWorkflowSetting.get(
    input.tenantId,
    input.userId,
    input.agentId,
    input.workflowName
  )
  if (!setting || !setting.enable) return requestInputs

  const presetInputs =
    setting.presetInputs && typeof setting.presetInputs === 'object'
      ? setting.presetInputs
      : {}
  const workflow = getClawWorkflow({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    name: input.workflowName,
  })
  const agentFill = new Set([
    ...(setting.agentFillInputs ?? []),
    ...(workflow ? getDefaultAgentFillInputs(workflow) : []),
  ])
  const merged = { ...presetInputs }
  for (const key of agentFill) {
    if (Object.prototype.hasOwnProperty.call(requestInputs, key)) {
      merged[key] = requestInputs[key]
    }
  }
  for (const key of systemInputKeys) {
    if (Object.prototype.hasOwnProperty.call(requestInputs, key)) {
      merged[key] = requestInputs[key]
    }
  }
  return merged
}

function isAgentWorkflowEnabled(input: {
  tenantId: number
  userId: number
  agentId?: number
  workflowName: string
}): boolean {
  if (!input.agentId) return true
  ensureAgentBuiltinWorkflowSettings({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
  })
  const setting = getClawWorkflowStore().agentWorkflowSetting.get(
    input.tenantId,
    input.userId,
    input.agentId,
    input.workflowName
  )
  return setting ? Boolean(setting.enable) : false
}

function buildAgentWorkflowLogData(input: {
  workflow: ClawWorkflowRecord
  status: string
  inputs?: Record<string, unknown>
  paused?: unknown
  result?: unknown
  data?: unknown
}) {
  const data = safeJsonParse(
    JSON.stringify(
      input.data ?? input.workflow.data ?? { nodes: [], edges: [] }
    ),
    { nodes: [], edges: [] } as unknown as WorkflowData,
    'claw.agentWorkflow.logData'
  )
  const dataWithInputs = applyInputsToStartNode(data, input.inputs ?? {})
  dataWithInputs.status = input.status as WorkflowStatus
  const dataState = dataWithInputs as WorkflowData & {
    state?: Record<string, unknown>
  }
  dataState.state = {
    ...(dataState.state ?? {}),
    kind: 'agentWorkflow',
    workflowName: input.workflow.name,
    roleWorkflowKey: input.workflow.roleWorkflowKey,
    inputs: input.inputs ?? {},
    paused: input.paused,
    result: input.result,
    updatedAt: new Date().toISOString(),
  }
  return JSON.stringify(dataWithInputs)
}

function cloneWorkflowData(data: unknown): WorkflowData {
  return safeJsonParse(
    JSON.stringify(data ?? { nodes: [], edges: [] }),
    { nodes: [], edges: [] } as unknown as WorkflowData,
    'claw.workflow.resumeClone'
  )
}

function collectExecutedNodeIds(data: WorkflowData): string[] {
  return (Array.isArray(data.nodes) ? data.nodes : [])
    .filter(
      (node) =>
        node.properties?.status === 'success' ||
        node.properties?.status === 'success_ignore'
    )
    .map((node) => node.id)
    .filter(Boolean)
}

export function resumeWorkflowFrom(input: {
  tenantId: number
  userId: number
  agentId?: number
  sessionId?: number
  sourceWorkflowLogId?: unknown
  asksChoice?: unknown
  retryFromRejected?: unknown
  workflowName: string
}): { workflowData: WorkflowData; resumeFrom: WorkflowResumeFrom } | null {
  const sourceLogId = Number(input.sourceWorkflowLogId ?? 0)
  if (!sourceLogId) return null
  const store = getClawWorkflowStore()
  const sourceLog = store.workflowLog.get(sourceLogId)
  if (!sourceLog) throw new Error('source workflow log not found')
  if (
    sourceLog.tenant_id !== input.tenantId ||
    sourceLog.user_id !== input.userId ||
    (input.agentId && sourceLog.agent_id !== input.agentId) ||
    (input.sessionId && sourceLog.session_id !== input.sessionId)
  ) {
    throw new Error('source workflow log not found')
  }
  const retryFromRejected = input.retryFromRejected === true
  const canRetryFromConsumedPausedLog =
    retryFromRejected &&
    sourceLog.status === 'success' &&
    sourceLog.status_msg === 'resumed'
  if (sourceLog.status !== 'paused' && !canRetryFromConsumedPausedLog) {
    throw new Error('source workflow log is not paused')
  }

  const workflowData = cloneWorkflowData(
    safeJsonParse(
      sourceLog.data,
      { nodes: [], edges: [] } as unknown as WorkflowData,
      'claw.workflow.resumeSource'
    )
  )
  workflowData.status = 'running'
  const choice = String(input.asksChoice ?? '').trim()
  if (retryFromRejected) {
    resetProgramerRetryNodes(workflowData)
  }
  if (choice) {
    const asksNode = workflowData.nodes.find(
      (node) => node.type === 'Asks' && node.properties?.status === 'pause'
    )
    if (asksNode) {
      asksNode.properties.data = {
        ...(asksNode.properties.data ?? {}),
        selectedChoice: choice,
      }
    }
  }

  const state =
    (workflowData as any).state &&
    typeof (workflowData as any).state === 'object'
      ? ((workflowData as any).state as Record<string, any>)
      : {}
  state.sourceWorkflowLogId = sourceLogId
  state.updatedAt = new Date().toISOString()
  ;(workflowData as any).state = state

  const context =
    state.context && typeof state.context === 'object'
      ? (state.context as Record<string, unknown>)
      : {}
  const executedNodes = Array.isArray(state.executedNodes)
    ? state.executedNodes.map(String)
    : collectExecutedNodeIds(workflowData)
  const resumeExecutedNodes = retryFromRejected
    ? executedNodes.filter((nodeId) => nodeId !== 'coder')
    : executedNodes

  return {
    workflowData,
    resumeFrom: {
      workflowName: String(state.roleWorkflowKey || input.workflowName),
      messages: [],
      context,
      pausedAt:
        typeof sourceLog.updated_at === 'string'
          ? sourceLog.updated_at
          : new Date().toISOString(),
      executedNodes: resumeExecutedNodes,
      workflowData,
    },
  }
}

function resetProgramerRetryNodes(workflowData: WorkflowData): void {
  const retryNodeIds = new Set(['coder'])
  for (const node of workflowData.nodes ?? []) {
    if (!retryNodeIds.has(node.id)) continue
    node.properties = {
      ...(node.properties ?? {}),
      status: 'idle',
      statusMsg: '',
    }
    if (node.properties.data && typeof node.properties.data === 'object') {
      delete (node.properties.data as Record<string, unknown>).selectedChoice
    }
  }
}

export async function runClawWorkflow(input: {
  tenantId: number
  userId: number
  workflowName?: string
  id?: number
  agentId?: number
  sessionId?: number
  taskId?: number
  chatId?: number
  outputSource?: 'web' | 'channel'
  inputs?: Record<string, unknown>
  stopNodeId?: string
  logId?: number
}): Promise<{
  logId: number
  status: 'running' | 'success' | 'paused'
  summary: string
  workflowName: string
  workflowTitle: string
}> {
  const workflow = getClawWorkflow({
    tenantId: input.tenantId,
    userId: input.userId,
    id: input.id,
    name: input.workflowName,
    agentId: input.agentId,
  })
  if (!workflow) throw new Error('workflow not found')
  if (!workflow.enable) throw new Error('workflow disabled')
  const isContinuationRun = Boolean(
    (input.inputs as Record<string, unknown> | undefined)?.sourceWorkflowLogId
  )
  if (!workflow.callable && !isContinuationRun)
    throw new Error('workflow is not callable')
  if (workflow.continuationOnly && !isContinuationRun)
    throw new Error('workflow is not callable')
  if (
    input.agentId &&
    workflow.agentIds.length > 0 &&
    !workflow.agentIds.includes(input.agentId) &&
    !getClawWorkflowStore().agentWorkflowSetting.get(
      input.tenantId,
      input.userId,
      input.agentId,
      workflow.name
    )
  ) {
    throw new Error('workflow is not authorized for this agent')
  }
  if (
    !isAgentWorkflowEnabled({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      workflowName: workflow.name,
    })
  ) {
    throw new Error('workflow disabled for this agent')
  }

  const mergedInputs = mergeWorkflowInputs({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    workflowName: workflow.name,
    inputs: input.inputs,
  })

  if (workflow.kind === 'agentWorkflow') {
    if (!input.agentId || !workflow.roleWorkflowKey)
      throw new Error('agent workflow requires agentId')
    const store = getClawWorkflowStore()
    const resumeFrom = resumeWorkflowFrom({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      workflowName: workflow.roleWorkflowKey,
      sourceWorkflowLogId: mergedInputs.sourceWorkflowLogId,
      asksChoice: mergedInputs.asksChoice ?? mergedInputs.reviewChoice,
      retryFromRejected: mergedInputs.retryFromRejected,
    })
    const seqId = store.workflowLog.getNextSeqId(0, input.tenantId)
    const logId = store.workflowLog.add({
      tenantId: input.tenantId,
      userId: input.userId,
      workflowId: 0,
      workflowName: workflow.name,
      name: workflow.title,
      data: buildAgentWorkflowLogData({
        workflow,
        status: 'running',
        inputs: mergedInputs,
        data: resumeFrom?.workflowData,
      }),
      seqId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      agentId: input.agentId,
    })
    const sourceWorkflowLogId = Number(mergedInputs.sourceWorkflowLogId ?? 0)
    if (sourceWorkflowLogId > 0) {
      store.workflowLog.updateStatus(sourceWorkflowLogId, 'success', 'resumed')
    }
    store.workflowLog.appendLog(
      logId,
      `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [INFO] 工作流开始执行：${workflow.title || workflow.name}\n`
    )
    const toolCallId = getActiveWorkflowExecuteToolCallId(
      input.agentId!,
      input.sessionId!
    )
    if (toolCallId) {
      eventBus.emit('claw:workflowExecute:logReady', {
        agentId: input.agentId!,
        sessionId: input.sessionId!,
        toolCallId,
        workflowName: workflow.name,
        workflowTitle: workflow.title,
        logId,
        status: 'running',
      })
    }
    const result = await handleAgentTurn({
      source: 'api',
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      context: {
        workflowInputs: mergedInputs,
        workflowLogId: logId,
        ...(resumeFrom ? { workflowResumeFrom: resumeFrom.resumeFrom } : {}),
      },
      content: clawMessage.text(
        `请执行工作流 ${workflow.name}，入参：${JSON.stringify(mergedInputs)}`
      ),
      workflowName: workflow.roleWorkflowKey,
    })
    const currentData = safeJsonParse(
      store.workflowLog.get(logId)?.data ?? '{}',
      workflow.data ?? { nodes: [], edges: [] },
      'claw.agentWorkflow.currentData'
    )
    if (result.type === 'paused') {
      store.workflowLog.appendLog(
        logId,
        `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [WARN] 工作流已暂停：${result.reason}\n`
      )
      store.workflowLog.updateStatus(
        logId,
        'paused',
        result.reason,
        buildAgentWorkflowLogData({
          workflow,
          status: 'paused',
          inputs: mergedInputs,
          result,
          data: currentData,
        })
      )
    } else if (result.type === 'failed') {
      store.workflowLog.appendLog(
        logId,
        `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [ERROR] 工作流执行失败：${result.error}\n`
      )
      store.workflowLog.updateStatus(
        logId,
        'failed',
        result.error,
        buildAgentWorkflowLogData({
          workflow,
          status: 'failed',
          inputs: mergedInputs,
          result,
          data: currentData,
        })
      )
      throw new Error(result.error)
    } else {
      store.workflowLog.appendLog(
        logId,
        `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [INFO] 工作流执行完成\n`
      )
      store.workflowLog.updateStatus(
        logId,
        'success',
        '',
        buildAgentWorkflowLogData({
          workflow,
          status: 'success',
          inputs: mergedInputs,
          result,
          data: currentData,
        })
      )
    }
    return {
      logId,
      status: result.type === 'paused' ? 'paused' : 'success',
      summary: (result as any).text ?? '',
      workflowName: workflow.name,
      workflowTitle: workflow.title,
    }
  }

  const store = getClawWorkflowStore()
  const workflowData = applyWorkflowModelsToNodes(
    applyInputsToStartNode(workflow.data as WorkflowData, mergedInputs),
    workflow.models
  )

  // Determine logId: reuse existing log or create a new one
  let logId: number
  if (input.logId) {
    // Reuse existing log — verify it belongs to this workflow and tenant
    const existingLog = store.workflowLog.get(input.logId)
    if (!existingLog) throw new Error('workflow log not found')
    if (
      existingLog.tenant_id !== input.tenantId ||
      existingLog.workflow_id !== (workflow.id ?? 0)
    )
      throw new Error('log does not belong to this workflow')
    logId = input.logId
    // Reset log: update data, status to running, clear end_time and start_time
    store.workflowLog.updateStatus(
      logId,
      'running',
      '',
      JSON.stringify(workflowData),
      { endTime: null, startTime: Date.now() }
    )
    store.workflowLog.clearLogs(logId)
  } else {
    const seqId = store.workflowLog.getNextSeqId(
      workflow.id ?? 0,
      input.tenantId
    )
    logId = store.workflowLog.add({
      tenantId: input.tenantId,
      userId: input.userId,
      workflowId: workflow.id ?? 0,
      workflowName: workflow.name,
      name: workflow.title,
      data: JSON.stringify(workflowData),
      seqId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      agentId: input.agentId,
    })
  }
  void eventBus.emit('claw:workflow:statusChanged', {
    workflowLogId: logId,
    workflowName: workflow.name,
    agentId: input.agentId,
    sessionId: input.sessionId,
    taskId: input.taskId,
    status: 'running',
  })
  store.workflowLog.appendLog(
    logId,
    `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [INFO] 工作流开始执行：${workflow.title || workflow.name}\n`
  )

  const checkResult = await workflowCheck(workflowData, 'zh-CN')
  if (!checkResult.valid) {
    const msg = checkResult.errors[0] ?? 'workflow check failed'
    store.workflowLog.updateStatus(logId, 'failed', msg)
    throw new Error(msg)
  }
  let paused = false
  const sharedContext: Record<string, any> = {}
  const workflowWs = useClawWorkflowWebSocket()
  startExecution(
    logId,
    workflowData,
    {
      tenantId: input.tenantId,
      userId: input.userId,
      lang: 'zh-CN',
      sharedContext,
    },
    (event) => {
      appendWorkflowEventLog(logId, workflowData, event)
      if (event.type === 'nodeStart' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          nodeId: String(event.nodeId),
          status: 'running',
        })
      } else if (event.type === 'nodeFinish' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          nodeId: String(event.nodeId),
          status: 'success',
        })
      } else if (event.type === 'nodeStatusChange' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          nodeId: String(event.nodeId),
          status:
            event.status === 'pause'
              ? 'pause'
              : event.status === 'failed'
                ? 'failed'
                : event.status === 'running'
                  ? 'running'
                  : 'idle',
          statusMsg: event.statusMsg,
        })
      }
      if (event.type === 'workflowStatusChange' && event.status === 'pause') {
        paused = true
        store.workflowLog.updateStatus(
          logId,
          'paused',
          event.statusMsg || '',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          status: 'paused',
          statusMsg: event.statusMsg || '',
        })
        if (input.outputSource === 'web') {
          const asksNode = findPausedAsksNode(workflowData)
          if (asksNode) {
            emitAsksMessage({
              tenantId: input.tenantId,
              userId: input.userId,
              agentId: input.agentId,
              sessionId: input.sessionId,
              chatId: input.chatId,
              taskId: input.taskId,
              logId,
              node: asksNode,
            })
          }
        }
      } else if (event.type === 'workflowFinish') {
        if (paused) return
        store.workflowLog.appendLog(
          logId,
          `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [${event.success ? 'INFO' : 'ERROR'}] 工作流${event.success ? '执行完成' : '执行失败'}${event.errors?.[0] ? `：${event.errors[0]}` : ''}\n`
        )
        store.workflowLog.updateStatus(
          logId,
          event.success ? 'success' : 'failed',
          event.errors?.[0] ?? '',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          status: event.success ? 'success' : 'failed',
          statusMsg: event.errors?.[0] ?? '',
        })
        if (
          event.success &&
          input.outputSource === 'web' &&
          input.agentId &&
          input.sessionId
        ) {
          emitChatOutputMessages({
            tenantId: input.tenantId,
            userId: input.userId,
            agentId: input.agentId,
            sessionId: input.sessionId,
            chatId: input.chatId,
            taskId: input.taskId,
            sharedContext,
          })
        }
      } else if (
        event.type === 'workflowStatusChange' &&
        event.status === 'cancelled'
      ) {
        store.workflowLog.appendLog(
          logId,
          `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [WARN] 工作流已取消\n`
        )
        store.workflowLog.updateStatus(
          logId,
          'cancelled',
          '用户已取消',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: logId,
          workflowName: workflow.name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId,
          status: 'cancelled',
          statusMsg: '用户已取消',
        })
      }
      workflowWs.emitToLog(logId, event)
    },
    { stopNodeId: input.stopNodeId }
  )
  return {
    logId,
    status: 'running',
    summary: 'workflow started',
    workflowName: workflow.name,
    workflowTitle: workflow.title,
  }
}

export function cancelClawWorkflow(logId: number): boolean {
  const cancelled = cancelExecution(logId)
  if (cancelled) {
    const store = getClawWorkflowStore()
    store.workflowLog.appendLog(
      logId,
      `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [WARN] 工作流已取消\n`
    )
    store.workflowLog.updateStatus(logId, 'cancelled', '用户已取消')
  }
  return cancelled
}

export async function resumeClawWorkflow(input: {
  tenantId: number
  userId: number
  logId: number
  choice: string
  agentId?: number
  sessionId?: number
  chatId?: number
  taskId?: number
  outputSource?: 'web' | 'channel'
}): Promise<number> {
  const store = getClawWorkflowStore()
  const log = store.workflowLog.get(input.logId)
  if (!log) throw new Error('workflow log not found')
  if (log.tenant_id !== input.tenantId || log.user_id !== input.userId) {
    throw new Error('workflow log not found')
  }
  if (log.status !== 'paused') throw new Error('workflow log is not paused')
  const workflowData = safeJsonParse(
    log.data,
    {} as WorkflowData,
    'claw.workflow.resumeData'
  )
  const asksNode = workflowData.nodes?.find(
    (node) => node.type === 'Asks' && node.properties?.status === 'pause'
  )
  if (!asksNode) throw new Error('asks node not found')
  asksNode.properties.data = {
    ...(asksNode.properties.data ?? {}),
    selectedChoice: input.choice,
  }
  asksNode.properties.status = 'idle'
  asksNode.properties.statusMsg = ''
  store.workflowLog.updateStatus(
    input.logId,
    'running',
    '',
    JSON.stringify(workflowData),
    { endTime: null }
  )
  void eventBus.emit('claw:workflow:statusChanged', {
    workflowLogId: input.logId,
    workflowName: log.workflow_name,
    agentId: input.agentId,
    sessionId: input.sessionId,
    taskId: input.taskId || log.task_id || undefined,
    status: 'running',
  })
  store.workflowLog.appendLog(
    input.logId,
    `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [INFO] 工作流继续执行\n`
  )

  let paused = false
  const sharedContext: Record<string, any> = {}
  const workflowWs = useClawWorkflowWebSocket()
  startExecution(
    input.logId,
    workflowData,
    {
      tenantId: input.tenantId,
      userId: input.userId,
      lang: 'zh-CN',
      sharedContext,
    },
    (event) => {
      appendWorkflowEventLog(input.logId, workflowData, event)
      if (event.type === 'nodeStart' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          nodeId: String(event.nodeId),
          status: 'running',
        })
      } else if (event.type === 'nodeFinish' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          nodeId: String(event.nodeId),
          status: 'success',
        })
      } else if (event.type === 'nodeStatusChange' && event.nodeId) {
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          nodeId: String(event.nodeId),
          status:
            event.status === 'pause'
              ? 'pause'
              : event.status === 'failed'
                ? 'failed'
                : event.status === 'running'
                  ? 'running'
                  : 'idle',
          statusMsg: event.statusMsg,
        })
      }
      if (event.type === 'workflowStatusChange' && event.status === 'pause') {
        paused = true
        store.workflowLog.updateStatus(
          input.logId,
          'paused',
          event.statusMsg || '',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          status: 'paused',
          statusMsg: event.statusMsg || '',
        })
        if (input.outputSource === 'web') {
          const asksNode = findPausedAsksNode(workflowData)
          if (asksNode) {
            emitAsksMessage({
              tenantId: input.tenantId,
              userId: input.userId,
              agentId: input.agentId,
              sessionId: input.sessionId,
              chatId: input.chatId,
              taskId: input.taskId,
              logId: input.logId,
              node: asksNode,
            })
          }
        }
      } else if (event.type === 'workflowFinish') {
        if (paused) return
        store.workflowLog.appendLog(
          input.logId,
          `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [${event.success ? 'INFO' : 'ERROR'}] 工作流${event.success ? '执行完成' : '执行失败'}${event.errors?.[0] ? `：${event.errors[0]}` : ''}\n`
        )
        store.workflowLog.updateStatus(
          input.logId,
          event.success ? 'success' : 'failed',
          event.errors?.[0] ?? '',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          status: event.success ? 'success' : 'failed',
          statusMsg: event.errors?.[0] ?? '',
        })
        if (
          event.success &&
          input.outputSource === 'web' &&
          input.agentId &&
          input.sessionId
        ) {
          emitChatOutputMessages({
            tenantId: input.tenantId,
            userId: input.userId,
            agentId: input.agentId,
            sessionId: input.sessionId,
            chatId: input.chatId,
            taskId: input.taskId,
            sharedContext,
          })
        }
      } else if (
        event.type === 'workflowStatusChange' &&
        event.status === 'cancelled'
      ) {
        store.workflowLog.appendLog(
          input.logId,
          `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [WARN] 工作流已取消\n`
        )
        store.workflowLog.updateStatus(
          input.logId,
          'cancelled',
          '用户已取消',
          JSON.stringify(workflowData)
        )
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: input.logId,
          workflowName: log.workflow_name,
          agentId: input.agentId,
          sessionId: input.sessionId,
          taskId: input.taskId || log.task_id || undefined,
          status: 'cancelled',
          statusMsg: '用户已取消',
        })
      }
      workflowWs.emitToLog(input.logId, event)
    },
    { isContinue: true }
  )
  return input.logId
}
