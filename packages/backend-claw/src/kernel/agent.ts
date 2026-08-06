/**
 * AgentWorkflowRunner — executes a role's declarative workflow using
 * the workflow engine (packages/backend/src/workflow).
 *
 * Execution model:
 *  1. Convert the YAML workflow definition to WorkflowData via buildWorkflowData().
 *  2. Build a sharedContext containing the agent, agentContext, chatId, and mutable state.
 *  3. Execute via startExecution() with the sharedContext injected into execContext.
 *  4. Return the final assistant text from sharedContext.state.lastOutput.
 */

import type { MessageContent } from '@langchain/core/messages'
import { HumanMessage } from '@langchain/core/messages'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { buildSystemInfoPrompt } from '../../../backend/src/utils/env'
import { type LocaleKey } from '../../../backend/src/locale/index.js'
import type {
  Agent,
  RoleWorkflowNode,
  AgentWorkflowDefinition,
  ClawMessage,
  ModelRef,
} from '../types/index.js'
import { clawMessage } from '../types/index.js'
import type { AgentContext } from '../../../backend/src/model/types.js'
import { createLogger } from './logger.js'
import { clawDb } from '../storage/store/index.js'
import {
  AgentLoopControls,
  processMessage,
  runningSessions,
  setWorkflowProcessing,
  clearWorkflowProcessing,
  registerWorkflowCancel,
  type AgentLoopResult,
} from './model.js'
import { buildWorkflowData } from './workflowBuilder.js'
import { inputSchemaForAgentWorkflow } from './workflowInputSchema.js'
import {
  applyAgentWorkflowInputsToStartNode,
  getRuntimeWorkflowInputs,
  mergeAgentWorkflowRuntimeInputs,
  setWorkflowDataNodeStatus,
} from './agentWorkflowRuntime.js'
import {
  cancelExecution,
  startExecution,
} from '../../../backend/src/workflow/runner.js'
import type { WorkflowData } from '../../../backend/src/workflow/type.js'
import { registerAgentNodes } from '../nodes/index.js'
import type { WorkflowSharedContext, WorkflowState } from '../nodes/types.js'
import {
  setWorkflowActive,
  setWorkflowPaused,
  setWorkflowIdle,
  getSessionWorkflow,
  deserializePausedMessages,
  type WorkflowPausedContext,
} from './sessionWorkflow.js'
import { eventBus } from '../event/eventBus.js'
import { routeWorkflowIntent } from './platformRouter.js'
import { listWorkflowCatalog } from './workflowCatalog.js'
import { useClawWorkflowWebSocket } from '../websocket/workflow.js'
import type { AgentMessageContent } from '../storage/store/agentMessage.js'

// Register custom agent nodes once at module load time
registerAgentNodes()

const logger = createLogger('agent')

export function updateWorkflowSessionContext(
  sessionId: number,
  context: Record<string, unknown>
): void {
  const current = clawDb.getSessionData(sessionId)
  clawDb.updateSessionData(sessionId, { ...current, ...context })
}

function findPausedAsksNode(workflowData: any): any | null {
  return (
    (
      (Array.isArray(workflowData.nodes) ? workflowData.nodes : []) as any[]
    ).find(
      (node) => node.type === 'Asks' && node.properties?.status === 'pause'
    ) ?? null
  )
}

function emitAgentWorkflowAsksMessage(input: {
  agent: Agent
  agentContext: AgentContext
  sessionId: number
  chatId: number
  channelId?: number
  workflowLogId?: number
  node: any
}): void {
  if (!input.workflowLogId) return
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
  const actionView = input.node.properties?.runData?.actionView
  const dbContent: AgentMessageContent = {
    role: 'assistant',
    text: '',
    asks: [
      {
        id: `workflow:${input.workflowLogId}:${input.node.id}`,
        question,
        options: normalizedOptions,
      },
    ],
    ...(actionView ? { actionView } : {}),
    source:
      (input.channelId ?? 0) === 0 ||
      input.agentContext.source === 'session' ||
      input.agentContext.source === 'web'
        ? 'web'
        : 'channel',
    timestamp: String(Date.now()),
  }
  void eventBus.emit('claw:message:outgoing', {
    agentId: input.agent.id,
    chatId: input.chatId,
    content: clawMessage.text(''),
    userId: input.agentContext.userId,
    channelId: input.channelId,
    source: (dbContent.source ?? undefined) as
      | 'channel'
      | 'web'
      | 'cron'
      | 'webhook'
      | 'task_job'
      | 'agent_call'
      | undefined,
    sessionId: input.sessionId,
    msgId: `workflow:${input.workflowLogId}:${input.node.id}`,
    dbContent,
    agentContext: input.agentContext,
  })
}

function getExternalWorkflowLogId(agentContext: AgentContext): number {
  const raw = agentContext.workflowLogId
  const logId = Number(raw)
  return Number.isFinite(logId) && logId > 0 ? logId : 0
}

function cloneWorkflowData(data: unknown): Record<string, any> {
  return safeJsonParse(
    JSON.stringify(data ?? {}),
    {} as Record<string, any>,
    'agent.workflowLog.clone'
  )
}

function getResumeAsksChoice(inputs: Record<string, unknown>): string {
  const choice = String(inputs.asksChoice ?? inputs.reviewChoice ?? '').trim()
  return choice
}

function applyResumeAsksChoice(
  workflowData: WorkflowData,
  inputs: Record<string, unknown>
): void {
  const choice = getResumeAsksChoice(inputs)
  if (!choice) return
  const asksNode = workflowData.nodes.find(
    (node) => node.type === 'Asks' && node.properties?.status !== 'success'
  )
  if (!asksNode) return
  asksNode.properties.data = {
    ...(asksNode.properties.data ?? {}),
    selectedChoice: choice,
  }
}

function persistExternalWorkflowResumeState(
  logId: number,
  context: Record<string, unknown>,
  executedNodes: string[]
): void {
  if (!logId) return
  const store = getClawWorkflowStore()
  const row = store.workflowLog.get(logId)
  if (!row) return
  const data = safeJsonParse(
    row.data,
    {} as Record<string, any>,
    'agent.workflowLog.resumeState'
  )
  data.state = {
    ...(data.state ?? {}),
    context,
    executedNodes,
    updatedAt: new Date().toISOString(),
  }
  store.workflowLog.updateData(logId, JSON.stringify(data))
}

function appendExternalWorkflowLog(
  logId: number,
  level: 'INFO' | 'WARN' | 'ERROR',
  message: string
): void {
  if (!logId) return
  const timestamp = new Date().toLocaleString('zh-CN', { hour12: false })
  getClawWorkflowStore().workflowLog.appendLog(
    logId,
    `[${timestamp}] [${level}] ${message}\n`
  )
}

function updateExternalWorkflowLogData(input: {
  logId: number
  workflowData: unknown
  workflowName?: string
  status?: string
}) {
  if (!input.logId) return
  const store = getClawWorkflowStore()
  const row = store.workflowLog.get(input.logId)
  if (!row) return
  const previous = safeJsonParse(
    row.data,
    {} as Record<string, any>,
    'agent.workflowLog.previous'
  )
  const incoming = cloneWorkflowData(input.workflowData)
  if (input.status) incoming.status = input.status
  const previousState =
    previous.state && typeof previous.state === 'object'
      ? (previous.state as Record<string, any>)
      : {}
  const previousWorkflowName = String(previousState.roleWorkflowKey ?? '')
  const incomingWorkflowName = String(input.workflowName ?? '')
  const shouldPreservePrimary =
    Boolean(previousWorkflowName) &&
    Boolean(incomingWorkflowName) &&
    previousWorkflowName !== incomingWorkflowName &&
    Array.isArray(previous.nodes) &&
    previous.nodes.length > 0
  const runs = Array.isArray(previousState.runs) ? [...previousState.runs] : []
  const snapshotData = cloneWorkflowData(incoming)
  if (snapshotData.state && typeof snapshotData.state === 'object') {
    delete (snapshotData.state as Record<string, unknown>).runs
  }
  const runIndex = runs.findIndex(
    (item: any) => item?.workflowName === incomingWorkflowName
  )
  const runSnapshot = {
    workflowName: incomingWorkflowName,
    status: input.status ?? incoming.status ?? 'running',
    data: snapshotData,
    updatedAt: new Date().toISOString(),
  }
  if (incomingWorkflowName) {
    if (runIndex >= 0) runs[runIndex] = runSnapshot
    else runs.push(runSnapshot)
  }
  const data = shouldPreservePrimary ? cloneWorkflowData(previous) : incoming
  if (input.status) data.status = input.status
  data.state = {
    ...previousState,
    ...(incomingWorkflowName && !shouldPreservePrimary
      ? { roleWorkflowKey: incomingWorkflowName }
      : {}),
    ...(runs.length > 0 ? { runs } : {}),
    updatedAt: new Date().toISOString(),
  }
  store.workflowLog.updateData(input.logId, JSON.stringify(data))
}

// Re-export WorkflowState for external consumers
export type { WorkflowState }
export { mergeAgentWorkflowRuntimeInputs }

// ─── AgentWorkflowRunner ─────────────────────────────────────────────────────

export type WorkflowProgressEvent =
  | { type: 'turn_start'; userText: string }
  | { type: 'node_start'; nodeId: string; nodeType: string; nodeTitle: string }
  | {
      type: 'node_finish'
      nodeId: string
      nodeType: string
      nodeTitle: string
      status: string
      durationMs: number | null
      model: string
      tools: string[]
      newRawMessages: any[]
    }
  | {
      type: 'model_call_end'
      nodeId: string
      round: number
      model: string
      durationMs: number
      promptTokens?: number
      completionTokens?: number
      responsePreview?: string
      requestBody?: unknown
      responseBody?: unknown
    }
  | {
      type: 'tool_call_end'
      nodeId: string
      round: number
      toolName: string
      toolCallId: string
      args: unknown
      output: string
      success: boolean
      durationMs: number
      error?: string
      meta?: Record<string, any>
    }

type AgentWorkflowResumeContext = WorkflowPausedContext & {
  workflowData?: WorkflowData
}

export class AgentWorkflowRunner {
  private readonly agent: Agent

  constructor(agent: Agent) {
    if (!agent.config.agents || Object.keys(agent.config.agents).length === 0) {
      throw new Error(
        `Agent "${agent.title}" (role=${agent.roleName}) has no workflow config. ` +
          'Add an `agents` block to the role config.yaml.'
      )
    }
    this.agent = agent
  }

  async run(
    agentContext: AgentContext,
    content: ClawMessage,
    param?: {
      chatId?: number
      channelId?: number
      progressCallback?: (event: WorkflowProgressEvent) => void
    }
  ): Promise<AgentLoopResult> {
    const chatId = param?.chatId ?? 0
    const channelId = param?.channelId

    const callableWorkflowKeys = new Set(
      listWorkflowCatalog({ agentId: this.agent.id, callableOnly: true })
        .filter((item) => item.roleName === this.agent.roleName)
        .map((item) => item.roleWorkflowKey)
        .filter((item): item is string => !!item)
    )
    const workflowEntries = Object.entries(this.agent.config.agents!).filter(
      ([key]) =>
        callableWorkflowKeys.size === 0 || callableWorkflowKeys.has(key)
    )

    // Determine which workflow to run
    let workflow: AgentWorkflowDefinition | undefined

    if (workflowEntries.length === 0) {
      workflow = undefined
    } else if (workflowEntries.length === 1) {
      workflow = workflowEntries[0]![1]
    } else {
      const intentKey = await this._runIntentRouter(
        agentContext,
        content,
        workflowEntries
      )
      workflow = this.agent.config.agents![intentKey]
    }

    if (!workflow) {
      return processMessage(
        this.agent,
        chatId,
        content,
        'default',
        channelId,
        undefined,
        agentContext.sessionId ?? 0,
        agentContext
      )
    }

    return this._runGraph(
      agentContext,
      workflow,
      content,
      chatId,
      channelId,
      undefined,
      param?.progressCallback
    )
  }

  /** Directly run a named workflow, bypassing the intent router. Used for internal workflow execution. */
  async runWorkflow(
    agentContext: AgentContext,
    content: ClawMessage,
    workflowName: string,
    param?: {
      chatId?: number
      channelId?: number
      progressCallback?: (event: WorkflowProgressEvent) => void
    }
  ): Promise<AgentLoopResult> {
    const workflow = this.agent.config.agents![workflowName]
    if (!workflow) {
      throw new Error(
        `Agent "${this.agent.title}" has no workflow "${workflowName}"`
      )
    }
    const runtimeInputs = getRuntimeWorkflowInputs(agentContext)
    const directResume = (
      agentContext as AgentContext & {
        workflowResumeFrom?: AgentWorkflowResumeContext
      }
    ).workflowResumeFrom
    const sourceWorkflowLogId = Number(runtimeInputs.sourceWorkflowLogId ?? 0)
    const sessionWorkflow = sourceWorkflowLogId
      ? getSessionWorkflow(agentContext.sessionId ?? 0)
      : undefined
    const paused =
      directResume?.workflowName === workflowName
        ? directResume
        : sessionWorkflow?.paused?.workflowName === workflowName
          ? sessionWorkflow.paused
          : undefined
    return this._runGraph(
      agentContext,
      workflow,
      content,
      param?.chatId ?? 0,
      param?.channelId,
      paused,
      param?.progressCallback
    )
  }

  private async _runIntentRouter(
    agentContext: AgentContext,
    content: ClawMessage,
    workflowEntries: [string, AgentWorkflowDefinition][]
  ): Promise<string> {
    const workflowNames = workflowEntries.map(([k]) => k)
    const key = await routeWorkflowIntent({
      agent: this.agent,
      bizId: String(agentContext.sessionId),
      userMessage:
        typeof buildUserContent(content) === 'string'
          ? (buildUserContent(content) as string)
          : JSON.stringify(buildUserContent(content)),
      workflows: workflowEntries.map(([name, item]) => ({
        name,
        description: item.description,
      })),
    })
    return workflowNames.includes(key) ? key : 'chat'
  }

  private async _runGraph(
    agentContext: AgentContext,
    workflow: AgentWorkflowDefinition,
    content: ClawMessage,
    chatId: number,
    channelId?: number,
    /** If provided, resume from this paused state instead of starting fresh */
    resumeFrom?: AgentWorkflowResumeContext,
    progressCallback?: (event: WorkflowProgressEvent) => void
  ): Promise<AgentLoopResult> {
    const log = agentContext.logger ?? logger

    const workflowName =
      Object.entries(this.agent.config.agents ?? {}).find(
        ([, v]) => v === workflow
      )?.[0] ?? 'unknown'
    const fullWorkflowName = `${this.agent.roleName}.${workflowName}`
    const setting = getClawWorkflowStore().agentWorkflowSetting.get(
      Number(this.agent.tenantId),
      Number(this.agent.userId),
      Number(this.agent.id),
      fullWorkflowName
    )

    const persistedContext = agentContext.sessionId
      ? clawDb.getSessionData(agentContext.sessionId)
      : {}

    const userText =
      content.type === 'image'
        ? (content.image?.caption ?? '')
        : (content.text ?? '')

    let state: WorkflowState
    const mergedWorkflowInputs = mergeAgentWorkflowRuntimeInputs({
      agent: this.agent,
      workflowName,
      requestInputs: getRuntimeWorkflowInputs(agentContext),
    })
    const workflowInputs =
      Object.keys(mergedWorkflowInputs).length > 0
        ? { workflowInputs: mergedWorkflowInputs }
        : {}
    if (resumeFrom) {
      // Restore messages + context from paused state; append user reply as new message
      const restoredMessages = deserializePausedMessages(resumeFrom)
      const restoredCount = restoredMessages.length // all restored messages are already in DB
      restoredMessages.push(new HumanMessage(userText))
      state = {
        messages: restoredMessages,
        lastOutput: userText,
        context: { ...resumeFrom.context, ...workflowInputs },
        storedMessageCount: restoredCount, // only the new human message needs to be stored
      }
    } else {
      state = {
        messages: [new HumanMessage(buildUserContent(content))],
        lastOutput: userText,
        context: { ...persistedContext, ...workflowInputs },
        storedMessageCount: 0,
      }
    }

    const abortController = new AbortController()
    const sharedContext: WorkflowSharedContext = {
      state,
      agent: this.agent,
      agentContext,
      chatId,
      channelId,
      workflowName: fullWorkflowName,
      workflowModels: workflow.models ?? {},
      modelOverrides: setting?.modelOverrides ?? {},
      abortSignal: abortController.signal,
      progressCallback: progressCallback as
        | ((event: Record<string, unknown>) => void)
        | undefined,
    }

    // Emit turn_start before workflow nodes so client sees user message first.
    // Skip for auto-chained workflows (e.g. restorer → coder) to avoid
    // showing the same user message twice.
    if (!resumeFrom?.autoChained) {
      progressCallback?.({ type: 'turn_start', userText })
    }

    const workflowData = resumeFrom?.workflowData
      ? (cloneWorkflowData(resumeFrom.workflowData) as WorkflowData)
      : buildWorkflowData(workflow.graph, {
          startInputFields: inputSchemaForAgentWorkflow(
            this.agent,
            workflowName,
            workflow
          ),
        })
    applyAgentWorkflowInputsToStartNode(workflowData, mergedWorkflowInputs)
    if (resumeFrom) {
      applyResumeAsksChoice(workflowData, mergedWorkflowInputs)
    }

    // When resuming from a paused state, pre-mark previously-executed nodes as
    // 'success' so the engine's isContinue mode can skip them correctly.
    if (resumeFrom?.executedNodes?.length) {
      for (const nodeId of resumeFrom.executedNodes) {
        const node = workflowData.nodes.find((n) => n.id === nodeId)
        if (node) {
          node.properties.status = 'success'
        }
      }
    }

    const agentId = Number(this.agent.id)
    const tenantId = Number(this.agent.tenantId)
    const userId = Number(this.agent.userId)
    const sessionId = agentContext.sessionId ?? 0
    const now = () => new Date().toISOString()

    // 创建 workflow 记录
    const wfRow = clawDb.insertAgentWorkflow({
      tenantId,
      userId,
      agentId,
      sessionId,
      startAt: now(),
      state: { workflow: workflow.description ?? '' },
    })
    const wfId = wfRow.id
    sharedContext.workflowId = wfId
    log.info(`[workflow:start] id=${wfId} agent=${this.agent.title}`)

    // Emit workflow:start so agentLog can apply "工作流任务" label
    eventBus.emit('claw:workflow:start', {
      agentId,
      chatId,
      sessionId,
      workflowName,
      workflowId: wfId,
    })

    // nodeId -> DB row id
    const nodeRowMap = new Map<string, number>()
    // nodeId -> logs[]
    const nodeLogsMap = new Map<string, string[]>()
    // Track successfully executed node IDs for pause serialization
    const executedNodeIds = new Set<string>()
    // progress tracking
    const nodeStartTimes = new Map<string, number>()
    const externalWorkflowLogId = getExternalWorkflowLogId(agentContext)
    // Mark workflow as active in session state (after externalWorkflowLogId is available)
    setWorkflowActive(
      sessionId,
      workflowName,
      externalWorkflowLogId || undefined
    )
    const workflowWs = useClawWorkflowWebSocket()
    const activeNodeIds = new Set<string>()
    updateExternalWorkflowLogData({
      logId: externalWorkflowLogId,
      workflowData,
      workflowName,
      status: 'running',
    })
    if (externalWorkflowLogId) {
      void eventBus.emit('claw:workflow:statusChanged', {
        workflowLogId: externalWorkflowLogId,
        workflowName,
        agentId,
        sessionId,
        taskId: agentContext.taskId,
        status: 'running',
      })
    }
    let lastProgressMsgCount = progressCallback
      ? clawDb.listAgentMessageRawBySession(sessionId, 500).length
      : 0

    const runnerLogId = -wfId
    const runResult = new Promise<{ success: boolean; errors: string[] }>(
      (resolve) => {
        startExecution(
          runnerLogId,
          workflowData,
          {
            tenantId,
            userId,
            sharedContext,
          },
          (event) => {
            if (event.type === 'nodeStart') {
              handleNodeStart(event.nodeId, event.runInputs ?? {})
            } else if (event.type === 'nodeFinish') {
              handleNodeFinish(event.nodeId, event.result)
            } else if (event.type === 'workflowLog') {
              handleWorkflowLog(event.level, event.message)
            } else if (
              event.type === 'workflowStatusChange' &&
              event.status === 'pause'
            ) {
              state.control = { type: 'paused', reason: 'asks' }
              updateExternalWorkflowLogData({
                logId: externalWorkflowLogId,
                workflowData,
                workflowName,
                status: 'paused',
              })
              const asksNode = findPausedAsksNode(workflowData)
              if (asksNode) {
                emitAgentWorkflowAsksMessage({
                  agent: this.agent,
                  agentContext,
                  sessionId,
                  chatId,
                  channelId,
                  workflowLogId: externalWorkflowLogId,
                  node: asksNode,
                })
              }
            } else if (event.type === 'workflowFinish') {
              resolve({
                success: Boolean(event.success),
                errors: Array.isArray(event.errors)
                  ? event.errors.map(String)
                  : [],
              })
            }
          },
          { isContinue: Boolean(resumeFrom?.executedNodes?.length) }
        )
      }
    )

    function handleNodeStart(nodeId: string, runInputs: Record<string, any>) {
      nodeStartTimes.set(nodeId, Date.now())
      const nodeDef = workflowData.nodes.find((n) => n.id === nodeId)
      const nodeTitle = nodeDef?.properties?.title ?? nodeId
      const nodeType = nodeDef?.type ?? ''
      appendExternalWorkflowLog(
        externalWorkflowLogId,
        'INFO',
        `节点开始：${nodeTitle}`
      )
      progressCallback?.({ type: 'node_start', nodeId, nodeType, nodeTitle })
      activeNodeIds.add(nodeId)
      setWorkflowDataNodeStatus({
        workflowData,
        nodeId,
        status: 'running',
        runInputs,
        runData: { logs: [] },
      })
      updateExternalWorkflowLogData({
        logId: externalWorkflowLogId,
        workflowData,
        workflowName,
        status: 'running',
      })
      if (externalWorkflowLogId) {
        workflowWs.emitToLog(externalWorkflowLogId, {
          type: 'nodeStart',
          nodeId,
          nodeTitle,
        })
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: externalWorkflowLogId,
          workflowName,
          agentId,
          sessionId,
          taskId: agentContext.taskId,
          nodeId,
          nodeType,
          status: 'running',
        })
      }
      log.info(
        `[workflow:node:start] wf=${wfId} node=${nodeId}(${nodeType}) "${nodeTitle}"`
      )
      try {
        const nodeRow = clawDb.insertAgentWorkflowNode({
          tenantId,
          userId,
          agentId,
          sessionId,
          workflowId: wfId,
          startAt: now(),
          input: runInputs,
          state: { nodeId, nodeType, nodeTitle },
        })
        nodeRowMap.set(nodeId, nodeRow.id)
        nodeLogsMap.set(nodeId, [])
      } catch (e) {
        log.warn(`[workflow:node:start] failed to record node: ${String(e)}`)
      }
    }

    function handleNodeFinish(nodeId: string, result: any) {
      const rowId = nodeRowMap.get(nodeId)
      const nodeDef = workflowData.nodes.find((n) => n.id === nodeId)
      const nodeTitle = nodeDef?.properties?.title ?? nodeId
      const status =
        result.status === 'success' || result.status === 'success_ignore'
          ? 'success'
          : result.status === 'error'
            ? 'error'
            : result.status === 'pause'
              ? 'pause'
              : 'skip'
      const startTime = nodeStartTimes.get(nodeId)
      const durationMs = startTime != null ? Date.now() - startTime : null
      const finishMeta = result.runData?._meta as
        | Record<string, any>
        | undefined
      log.info(
        { meta: finishMeta },
        `[workflow:node:finish] wf=${wfId} node=${nodeId} status=${status} msg=${result.statusMsg ?? ''}`
      )
      appendExternalWorkflowLog(
        externalWorkflowLogId,
        status === 'error' ? 'ERROR' : 'INFO',
        `节点结束：${nodeTitle}，状态：${status}${durationMs != null ? `，耗时：${durationMs}ms` : ''}${result.statusMsg ? `，${result.statusMsg}` : ''}`
      )
      if (rowId != null) {
        try {
          const baseState = {
            nodeId,
            nodeType: nodeDef?.type ?? '',
            nodeTitle: nodeTitle,
          }
          clawDb.updateAgentWorkflowNode(rowId, {
            endAt: now(),
            status: status as any,
            output: result.runOutputs ?? {},
            logs: nodeLogsMap.get(nodeId) ?? [],
            state: finishMeta ? { ...baseState, ...finishMeta } : undefined,
          })
        } catch (e) {
          log.warn(`[workflow:node:finish] failed to update node: ${String(e)}`)
        }
      }
      const logs = nodeLogsMap.get(nodeId) ?? []
      const currentNode = workflowData.nodes.find((n) => n.id === nodeId)
      setWorkflowDataNodeStatus({
        workflowData,
        nodeId,
        status,
        statusMsg: result.statusMsg ?? '',
        runInputs: currentNode?.properties?.runInputs ?? {},
        runOutputs: result.runOutputs ?? {},
        runData: {
          ...(finishMeta ?? {}),
          logs,
        },
      })
      updateExternalWorkflowLogData({
        logId: externalWorkflowLogId,
        workflowData,
        workflowName,
        status: 'running',
      })
      if (externalWorkflowLogId) {
        workflowWs.emitToLog(externalWorkflowLogId, {
          type: 'nodeStatusChange',
          nodeId,
          nodeTitle,
          status,
          statusMsg: result.statusMsg ?? '',
          nodeData: workflowData.nodes.find((n) => n.id === nodeId)?.properties,
        })
        void eventBus.emit('claw:workflow:nodeChanged', {
          workflowLogId: externalWorkflowLogId,
          workflowName,
          agentId,
          sessionId,
          taskId: agentContext.taskId,
          nodeId,
          nodeType: nodeDef?.type ?? '',
          status:
            status === 'error'
              ? 'failed'
              : status === 'pause'
                ? 'pause'
                : status === 'success'
                  ? 'success'
                  : 'idle',
          statusMsg: result.statusMsg ?? '',
        })
      }
      nodeRowMap.delete(nodeId)
      nodeLogsMap.delete(nodeId)
      activeNodeIds.delete(nodeId)
      if (status === 'success') executedNodeIds.add(nodeId)
      if (progressCallback) {
        const allRawRows = clawDb.listAgentMessageRawBySession(sessionId, 500)
        const newRawMessages = allRawRows
          .slice(lastProgressMsgCount)
          .map((r) => {
            return safeJsonParse(r.message, {}, 'kernel.agent.message')
          })
        lastProgressMsgCount = allRawRows.length
        progressCallback({
          type: 'node_finish',
          nodeId,
          nodeType: nodeDef?.type ?? '',
          nodeTitle: nodeTitle,
          status,
          durationMs,
          model: finishMeta?.model ?? '',
          tools: Array.isArray(finishMeta?.tools) ? finishMeta.tools : [],
          newRawMessages,
        })
      }
      nodeStartTimes.delete(nodeId)
    }

    function handleWorkflowLog(level: string, message: unknown) {
      const text =
        typeof message === 'string' ? message : JSON.stringify(message)
      appendExternalWorkflowLog(
        externalWorkflowLogId,
        level === 'error' ? 'ERROR' : level === 'warn' ? 'WARN' : 'INFO',
        text
      )
      for (const nodeId of activeNodeIds) {
        const logs = nodeLogsMap.get(nodeId) ?? []
        logs.push(`[${level}] ${text}`)
        nodeLogsMap.set(nodeId, logs)
        setWorkflowDataNodeStatus({
          workflowData,
          nodeId,
          status: 'running',
          runData: { logs },
        })
      }
      updateExternalWorkflowLogData({
        logId: externalWorkflowLogId,
        workflowData,
        workflowName,
        status: 'running',
      })
      if (externalWorkflowLogId) {
        workflowWs.emitToLog(externalWorkflowLogId, {
          type: 'workflowLog',
          level,
          message: text,
        })
      }
      if (level === 'warn') log.warn(message)
      else if (level === 'error') log.error(message)
      else log.info(message)
    }

    // 注册 cancel 到 abortAgentLoop 体系，确保 /stop 能立即中断 workflow
    let workflowCancelled = false
    const cancelWrapper = () => {
      workflowCancelled = true
      abortController.abort()
      cancelExecution(runnerLogId)
    }
    sharedContext.cancelWorkflow = cancelWrapper
    setWorkflowProcessing(agentId, chatId)
    registerWorkflowCancel(agentId, chatId, cancelWrapper)
    if (agentContext.sessionId > 0) runningSessions.add(agentContext.sessionId)
    eventBus.emit('claw:session:running', {
      agentId,
      sessionId: agentContext.sessionId,
      running: true,
    })
    log.info(
      `[workflow:run] id=${wfId} agent=${this.agent.title} chat=${chatId} workflow=${workflowName}`
    )

    let success: boolean
    let errors: string[]
    try {
      const res = await runResult
      success = res.success
      errors = res.errors
    } finally {
      if (agentContext.sessionId > 0)
        runningSessions.delete(agentContext.sessionId)
      eventBus.emit('claw:session:running', {
        agentId,
        sessionId: agentContext.sessionId,
        running: false,
      })
      clearWorkflowProcessing(agentId, chatId)
    }

    // Detect asks pause first: asks tool calls cancelWorkflow() to stop graph execution,
    // which sets workflowCancelled = true. Must check pause state before workflowCancelled
    // to avoid treating an asks-pause as a user /stop abort.
    if (state.control?.type === 'paused' && state.control.reason === 'asks') {
      log.info(
        `[workflow:pause] id=${wfId} serializing paused state to session`
      )
      updateExternalWorkflowLogData({
        logId: externalWorkflowLogId,
        workflowData,
        workflowName,
        status: 'paused',
      })
      appendExternalWorkflowLog(
        externalWorkflowLogId,
        'WARN',
        '工作流已暂停：asks'
      )
      if (externalWorkflowLogId) {
        workflowWs.emitToLog(externalWorkflowLogId, {
          type: 'workflowStatusChange',
          status: 'pause',
          statusMsg: 'asks',
        })
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: externalWorkflowLogId,
          workflowName,
          agentId,
          sessionId,
          taskId: agentContext.taskId,
          status: 'paused',
          statusMsg: 'asks',
        })
      }
      if (sessionId) {
        persistExternalWorkflowResumeState(
          externalWorkflowLogId,
          state.context,
          [...executedNodeIds]
        )
        setWorkflowPaused(
          sessionId,
          workflowName,
          state.messages,
          state.context,
          [...executedNodeIds]
        )
        eventBus.emit('claw:workflow:end', {
          agentId,
          chatId,
          sessionId,
          workflowName,
          workflowLogId: externalWorkflowLogId,
          taskId: agentContext.taskId,
          status: 'paused',
        })
      }
      return AgentLoopControls.asks
    }

    // 如果 workflow 被用户主动取消，立即返回中止哨兵
    if (workflowCancelled) {
      log.info(
        `[workflow:abort] id=${wfId} agent=${this.agent.title} cancelled by /stop`
      )
      updateExternalWorkflowLogData({
        logId: externalWorkflowLogId,
        workflowData,
        workflowName,
        status: 'cancelled',
      })
      appendExternalWorkflowLog(externalWorkflowLogId, 'WARN', '工作流已取消')
      if (externalWorkflowLogId) {
        workflowWs.emitToLog(externalWorkflowLogId, {
          type: 'workflowStatusChange',
          status: 'cancelled',
          statusMsg: '用户已取消',
        })
        void eventBus.emit('claw:workflow:statusChanged', {
          workflowLogId: externalWorkflowLogId,
          workflowName,
          agentId,
          sessionId,
          taskId: agentContext.taskId,
          status: 'cancelled',
          statusMsg: '用户已取消',
        })
      }
      try {
        clawDb.updateAgentWorkflow(wfId, { endAt: now(), status: 'error' })
      } catch (_e) {
        /* ignore */
      }
      setWorkflowIdle(agentContext.sessionId)
      eventBus.emit('claw:workflow:end', {
        agentId,
        chatId,
        sessionId,
        workflowName,
        workflowLogId: externalWorkflowLogId,
        taskId: agentContext.taskId,
        status: 'cancelled',
      })
      return AgentLoopControls.aborted
    }

    // 更新 workflow 完成状态
    try {
      clawDb.updateAgentWorkflow(wfId, {
        endAt: now(),
        status: success ? 'success' : 'error',
      })
    } catch (e) {
      log.warn(
        `[workflow:finish] failed to update workflow record: ${String(e)}`
      )
    }

    if (success) {
      log.info(`[workflow:finish] id=${wfId} status=success`)
    } else {
      log.error(
        `[workflow:finish] id=${wfId} status=error errors=${JSON.stringify(errors)}`
      )
    }
    updateExternalWorkflowLogData({
      logId: externalWorkflowLogId,
      workflowData,
      workflowName,
      status: success ? 'success' : 'failed',
    })
    appendExternalWorkflowLog(
      externalWorkflowLogId,
      success ? 'INFO' : 'ERROR',
      success ? '工作流执行完成' : `工作流执行失败：${errors.join('; ')}`
    )
    if (externalWorkflowLogId) {
      workflowWs.emitToLog(externalWorkflowLogId, {
        type: 'workflowFinish',
        success,
        errors,
      })
      void eventBus.emit('claw:workflow:statusChanged', {
        workflowLogId: externalWorkflowLogId,
        workflowName,
        agentId,
        sessionId,
        taskId: agentContext.taskId,
        status: success ? 'success' : 'failed',
        statusMsg: errors.join('; '),
      })
    }
    if (agentContext.sessionId) {
      updateWorkflowSessionContext(agentContext.sessionId, state.context)
      setWorkflowIdle(agentContext.sessionId)
    }
    eventBus.emit('claw:workflow:end', {
      agentId,
      chatId,
      sessionId,
      workflowName,
      workflowLogId: externalWorkflowLogId,
      taskId: agentContext.taskId,
      status: success ? 'success' : 'failed',
    })

    if (!success && errors.length > 0) {
      log.error({ errors }, `[agent] workflow errors for ${this.agent.title}`)
      throw new Error(errors.join('\n'))
    }

    return state.lastOutput || '(no response)'
  }

  /**
   * Resume a paused workflow from saved session state.
   * Called by gateway when the session is in 'paused' mode and the intent is 'continue_workflow'.
   */
  async resumeWorkflow(
    agentContext: AgentContext,
    workflowName: string,
    paused: WorkflowPausedContext,
    content: ClawMessage,
    chatId: number,
    channelId?: number,
    progressCallback?: (event: WorkflowProgressEvent) => void
  ): Promise<AgentLoopResult> {
    const workflow = this.agent.config.agents?.[workflowName]
    if (!workflow) {
      logger.warn(
        `[resumeWorkflow] workflow "${workflowName}" not found — falling back to processMessage`
      )
      return processMessage(
        this.agent,
        chatId,
        content,
        'default',
        channelId,
        undefined,
        agentContext.sessionId ?? 0,
        agentContext
      )
    }
    return this._runGraph(
      agentContext,
      workflow,
      content,
      chatId,
      channelId,
      paused,
      progressCallback
    )
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildUserContent(content: ClawMessage): string | MessageContent {
  if (content.type === 'image' && content.image) {
    const parts: any[] = []
    const caption = content.image.caption?.trim() ?? ''
    parts.push({ type: 'text', text: caption || 'Please analyze this image.' })
    if (content.image.url) {
      parts.push({ type: 'image_url', image_url: { url: content.image.url } })
    } else if (content.image.data && content.image.mimeType) {
      const dataUrl = `data:${content.image.mimeType};base64,${content.image.data}`
      parts.push({ type: 'image_url', image_url: { url: dataUrl } })
    }
    return parts
  }
  return content.text ?? ''
}

export function buildNodeSystemPrompt(
  agent: Agent,
  node: RoleWorkflowNode,
  language: LocaleKey = 'en-US'
): string {
  const slot = node.modelSlot ?? (node.type === 'router' ? 'router' : 'default')
  const slots = agent.config.models
  const raw = slots?.[slot] ?? slots?.['default']
  const slotRef: ModelRef | undefined =
    typeof raw === 'string' ? { name: raw } : (raw as ModelRef | undefined)

  const base = slotRef?.systemPrompt ?? ''
  const extra = node.systemPromptExtra ? `\n\n${node.systemPromptExtra}` : ''
  const timeHint = `\n\n${buildSystemInfoPrompt(new Date(), language)}`
  const behaviorHint =
    node.type === 'router'
      ? '\n\n## Output Format\nYou are a route classifier. Reply ONLY with a single lowercase routing key. Output nothing else.'
      : ''

  return `${base}${extra}${behaviorHint}${timeHint}`.trim()
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function createAgentWorkflowRunner(
  agent: Agent
): AgentWorkflowRunner | null {
  if (!agent.config.agents || Object.keys(agent.config.agents).length === 0)
    return null
  return new AgentWorkflowRunner(agent)
}

export function agentHasWorkflow(agent: Agent): boolean {
  return !!agent.config.agents && Object.keys(agent.config.agents).length > 0
}

export const createAgentRunner = createAgentWorkflowRunner

export async function runAgentMessage(
  agent: Agent,
  agentContext: AgentContext,
  content: ClawMessage,
  options: {
    chatId: number
    channelId?: number
    sessionId?: number
    workflowName?: string
    /** @internal passed through to progressCallback */
    progressCallback?: (event: WorkflowProgressEvent) => void
  }
): Promise<AgentLoopResult> {
  if (agentHasWorkflow(agent)) {
    const runner = new AgentWorkflowRunner(agent)
    if (options.workflowName) {
      return runner.runWorkflow(agentContext, content, options.workflowName, {
        chatId: options.chatId,
        channelId: options.channelId,
        progressCallback: options.progressCallback,
      })
    }
    return runner.run(agentContext, content, {
      chatId: options.chatId,
      channelId: options.channelId,
      progressCallback: options.progressCallback,
    })
  }
  return processMessage(
    agent,
    options.chatId,
    content,
    'default',
    options.channelId,
    undefined,
    options.sessionId ?? 0,
    agentContext
  )
}
