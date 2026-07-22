import type { AgentContext } from '../../../backend/src/model/types.js'
import type { Agent, ClawMessage } from '../types/index.js'
import { AgentWorkflowRunner, agentHasWorkflow } from './agent.js'
import {
  AgentLoopControls,
  processMessage,
  type AgentLoopCompletedResult,
  type AgentLoopResult,
} from './model.js'
import { detectIntent } from './intentDetector.js'
import { createLogger } from './logger.js'
import {
  popWorkflowStack,
  setWorkflowIdle,
  type WorkflowMode,
  type SessionWorkflowData,
} from './sessionWorkflow.js'
import { getUserLang } from '../../../backend/src/locale/index.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { eventBus } from '../event/eventBus.js'
import { clawDb } from '../storage/store/index.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { resolveDecision, syncReviewMessageStatus } from './reviewService.js'
import {
  classifyReviewByKeywords,
  classifyReviewByLLM,
} from '../utils/reviewClassifier.js'
import {
  clearActiveWorkflowExecuteToolCallId,
  setActiveWorkflowExecuteToolCallId,
} from './workflowExecuteTracker.js'
import { findWorkflowByName } from './workflowCatalog.js'
const logger = createLogger('workflow-coordinator')

export interface WorkflowCoordinatorInput {
  agent: Agent
  agentContext: AgentContext
  content: ClawMessage
  chatId: number
  channelId?: number
  sessionId: number
  source?: string
  workflowName?: string
}

function normalizeVisibleWorkflowName(agent: Agent, workflowName: string) {
  return workflowName.includes('.')
    ? workflowName
    : `${agent.roleName}.${workflowName}`
}

function resolveAgentWorkflowTitle(agent: Agent, workflowName: string): string {
  const visibleWorkflowName = normalizeVisibleWorkflowName(agent, workflowName)
  return (
    findWorkflowByName(visibleWorkflowName, agent.id)?.title ??
    visibleWorkflowName
  )
}

function parseProgramerAuditContent(auditContent: string) {
  return safeJsonParse(
    auditContent,
    {} as Record<string, unknown>,
    'workflowCoordinator.programerAudit'
  )
}

function isProgramerAuditContent(content: Record<string, unknown>): boolean {
  return content.type === 'programer' || Array.isArray(content.reviewRefs)
}

function findLatestProgramerAudit(input: {
  agent: Agent
  tenantId: number
  userId: number
  sessionId: number
  status?: string
}) {
  return clawDb
    .listAgentAudits(input.tenantId, input.userId, {
      agentId: input.agent.id,
      sessionId: input.sessionId,
      ...(input.status ? { status: input.status } : {}),
      limit: 10,
    })
    .find((item) =>
      isProgramerAuditContent(parseProgramerAuditContent(item.content))
    )
}

export async function resolveProgramerPendingReviewDecision(input: {
  agent: Agent
  tenantId: number
  userId: number
  sessionId: number
  userText: string
  source?: string
}): Promise<'approved' | 'rejected' | 'cancelled' | null> {
  if (input.agent.roleName !== 'programer') return null
  const audit = findLatestProgramerAudit({
    agent: input.agent,
    tenantId: input.tenantId,
    userId: input.userId,
    sessionId: input.sessionId,
    status: 'pending',
  })
  if (!audit) return null

  const userText = input.userText.trim()
  let decision = classifyReviewByKeywords(userText)
  if (!decision) {
    decision = await classifyReviewByLLM(userText, {
      tenantId: input.tenantId,
      userId: input.userId,
      agent: input.agent,
    })
  }
  if (!decision) return null

  const result = resolveDecision({
    reviewId: audit.id,
    userId: input.userId,
    sessionId: input.sessionId,
    decision: {
      action: decision,
      comment: decision === 'rejected' ? userText : undefined,
    },
    sourceChannel:
      input.source === 'session' || input.source === 'web' ? 'web' : 'channel',
  })
  if (!result.success) return null
  const updated = clawDb.findAgentAuditByIdAndUser(audit.id, input.userId)
  if (updated) syncReviewMessageStatus(updated, decision)
  return decision
}

export function getProgramerContinuationWorkflowName(input: {
  agent: Agent
  tenantId: number
  userId: number
  sessionId: number
  logId: number
  fallback: string
}): string | null {
  if (input.agent.roleName !== 'programer') return input.fallback
  const audits = clawDb.listAgentAudits(input.tenantId, input.userId, {
    agentId: input.agent.id,
    sessionId: input.sessionId,
    limit: 10,
  })
  const programerAudits = audits
    .map((item) => {
      const content = parseProgramerAuditContent(item.content)
      return { item, content }
    })
    .filter(({ content }) => isProgramerAuditContent(content))
  const audit =
    programerAudits.find(({ content }) => {
      return Number(content.workflowLogId ?? 0) === input.logId
    })?.item ??
    (programerAudits[0]?.item.status === 'pending'
      ? undefined
      : programerAudits[0]?.item)
  if (!audit) {
    return input.fallback.endsWith('.merger')
      ? `${input.agent.roleName}.coder`
      : input.fallback
  }
  if (audit.status === 'approved') return `${input.agent.roleName}.coder`
  if (audit.status === 'rejected') return `${input.agent.roleName}.coder`
  if (audit.status === 'cancelled') return null
  return input.fallback
}

function finishAgentWorkflowExecuteLog(
  logId: number | undefined,
  status: 'paused' | 'success' | 'failed' | 'cancelled',
  statusMsg = ''
): void {
  if (!logId) return
  getClawWorkflowStore().workflowLog.updateStatus(logId, status, statusMsg)
}

function formatWorkflowExecuteResult(
  workflowName: string,
  workflowTitle: string,
  result: unknown
): string {
  if (typeof result === 'string') {
    return JSON.stringify({
      workflow_name: workflowName,
      workflowName,
      workflowTitle,
      status: 'success',
      summary: result,
    })
  }
  const maybe = result as Partial<AgentLoopCompletedResult> | undefined
  const workflow = maybe?.dbContent?.workflow
  const workflowExecute =
    maybe?.dbContent?.meta?.workflowExecute &&
    typeof maybe.dbContent.meta.workflowExecute === 'object'
      ? (maybe.dbContent.meta.workflowExecute as Record<string, unknown>)
      : undefined
  return JSON.stringify({
    workflow_name: workflowName,
    logId: workflow?.logId ?? workflowExecute?.logId,
    status: workflow?.status ?? workflowExecute?.status,
    summary: workflow?.summary ?? maybe?.dbContent?.text,
    workflowName:
      workflow?.name ?? String(workflowExecute?.workflowName ?? workflowName),
    workflowTitle:
      workflow?.title ?? String(workflowExecute?.workflowTitle ?? workflowTitle),
  })
}

async function runWithWorkflowExecuteStage<T>(input: {
  agent: Agent
  agentContext: AgentContext
  chatId: number
  channelId?: number
  sessionId?: number
  workflowName: string
  run: (agentContext: AgentContext) => Promise<T>
  formatEndResult?: (result: T) => string | undefined
}): Promise<T> {
  if (
    (input.agentContext as AgentContext & { source?: string }).source === 'api'
  ) {
    return input.run(input.agentContext)
  }

  const toolCallId = `workflow_execute_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`
  const workflowName = normalizeVisibleWorkflowName(
    input.agent,
    input.workflowName
  )
  const workflowTitle = resolveAgentWorkflowTitle(input.agent, workflowName)
  const startedAt = Date.now()
  const sessionId = Number(input.agentContext.sessionId ?? input.sessionId ?? 0)
  setActiveWorkflowExecuteToolCallId(input.agent.id, sessionId, toolCallId)
  eventBus.emit('claw:tool:start', {
    agentId: input.agent.id,
    chatId: input.chatId,
    sessionId,
    channelId: input.channelId,
    toolName: 'workflow_execute',
    toolCallId,
    params: { workflow_name: workflowName },
  })
  const workflowLogId: number | undefined = undefined
  const stageAgentContext = {
    ...input.agentContext,
    sessionId,
  } as AgentContext
  try {
    const result = await input.run(stageAgentContext)
    const isPausedResult =
      result &&
      typeof result === 'object' &&
      'type' in result &&
      result.type === 'paused'
    const isAbortedResult =
      result &&
      typeof result === 'object' &&
      'type' in result &&
      result.type === 'aborted'
    finishAgentWorkflowExecuteLog(
      workflowLogId,
      isPausedResult ? 'paused' : isAbortedResult ? 'cancelled' : 'success',
      isPausedResult ? 'asks' : ''
    )
    let eventResult =
      input.formatEndResult?.(result) ??
      formatWorkflowExecuteResult(workflowName, workflowTitle, result)
    const parsedEventResult = safeJsonParse(
      eventResult,
      {} as Record<string, unknown>,
      'workflowCoordinator.workflowExecuteEventResult'
    )
    if (
      !(parsedEventResult as Record<string, unknown>).logId &&
      isPausedResult &&
      sessionId > 0
    ) {
      const pausedLog =
        getClawWorkflowStore().workflowLog.findLatestPausedBySession({
          tenantId: input.agentContext.tenantId,
          userId: input.agentContext.userId,
          agentId: input.agentContext.agentId,
          sessionId,
        })
      if (pausedLog) {
        eventResult = JSON.stringify({
          workflow_name: workflowName,
          logId: pausedLog.id,
          status: 'paused',
          summary: pausedLog.status_msg,
          workflowName: pausedLog.workflow_name || workflowName,
          workflowTitle: pausedLog.name || workflowTitle,
        })
      }
    } else if (
      eventResult.trim().startsWith('{') &&
      parsedEventResult &&
      typeof parsedEventResult === 'object'
    ) {
      const parsed = parsedEventResult as Record<string, unknown>
      const patch: Record<string, unknown> = {}
      if (!parsed.workflowTitle) patch.workflowTitle = workflowTitle
      if (!parsed.logId && workflowLogId) patch.logId = workflowLogId
      if (Object.keys(patch).length > 0) {
        eventResult = JSON.stringify({ ...parsed, ...patch })
      }
    }
    eventBus.emit('claw:tool:end', {
      agentId: input.agent.id,
      chatId: input.chatId,
      sessionId,
      channelId: input.channelId,
      toolName: 'workflow_execute',
      toolCallId,
      success: true,
      durationMs: Date.now() - startedAt,
      result: eventResult,
    })
    return result
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    finishAgentWorkflowExecuteLog(
      workflowLogId,
      'failed',
      errorMessage
    )
    eventBus.emit('claw:tool:end', {
      agentId: input.agent.id,
      chatId: input.chatId,
      sessionId,
      channelId: input.channelId,
      toolName: 'workflow_execute',
      toolCallId,
      success: false,
      durationMs: Date.now() - startedAt,
      result: JSON.stringify({
        workflow_name: workflowName,
        workflowName,
        workflowTitle,
        logId: workflowLogId,
        status: 'failed',
        summary: errorMessage,
      }),
    })
    throw err
  } finally {
    clearActiveWorkflowExecuteToolCallId(input.agent.id, sessionId, toolCallId)
  }
}

async function runCallableWorkflowAsReply(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  taskId?: number
  chatId: number
  channelId?: number
  source?: string
  workflowName: string
  prompt?: string
  sourceWorkflowLogId?: number
  asksChoice?: string
}): Promise<AgentLoopResult> {
  const { runClawWorkflow } = await import('./clawWorkflowService.js')
  const extraInputs: Record<string, unknown> = {}
  if (input.sourceWorkflowLogId)
    extraInputs.sourceWorkflowLogId = input.sourceWorkflowLogId
  if (input.asksChoice) extraInputs.asksChoice = input.asksChoice
  const result = await runClawWorkflow({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    sessionId: input.sessionId,
    taskId: input.taskId,
    chatId: input.chatId,
    outputSource:
      input.source === 'session' && (input.channelId ?? 0) === 0
        ? 'web'
        : 'channel',
    workflowName: input.workflowName,
    inputs: input.prompt
      ? { ...extraInputs, prompt: input.prompt }
      : extraInputs,
  })
  if (result.status === 'paused') return AgentLoopControls.asks
  const userLang = await getUserLang(input.tenantId, input.userId)
  const isZh = userLang !== 'en-US'
  const statusText = isZh
    ? result.status === 'running'
      ? '已启动'
      : '已完成'
    : result.status === 'running'
      ? 'started'
      : 'completed'
  const text = isZh
    ? `工作流${statusText}：${input.workflowName}\n${result.summary}`
    : `Workflow ${statusText}: ${input.workflowName}\n${result.summary}`
  const messageSource =
    input.source === 'session' && (input.channelId ?? 0) === 0
      ? 'web'
      : 'channel'
  return {
    type: 'completed',
    text,
    dbContent: {
      role: 'assistant',
      text: result.summary,
      meta: {
        workflowExecute: {
          workflowName: result.workflowName,
          workflowTitle: result.workflowTitle,
          status: result.status === 'running' ? 'running' : 'success',
          logId: result.logId || undefined,
        },
      },
      source: messageSource,
      timestamp: String(Date.now()),
    },
  } satisfies AgentLoopCompletedResult
}

export async function runWorkflowCoordinator(
  input: WorkflowCoordinatorInput
): Promise<AgentLoopResult> {
  const {
    agent,
    agentContext,
    content,
    chatId,
    channelId,
    sessionId,
    workflowName,
  } = input

  if (!agentHasWorkflow(agent)) {
    return processMessage(
      agent,
      chatId,
      content,
      'default',
      channelId,
      agentContext.taskId,
      sessionId,
      agentContext
    )
  }

  const runner = new AgentWorkflowRunner(agent)
  if (workflowName) {
    if (!agent.config.agents?.[workflowName]) {
      return runWithWorkflowExecuteStage({
        agent,
        agentContext,
        chatId,
        channelId,
        sessionId,
        workflowName,
        run: () =>
          runCallableWorkflowAsReply({
            tenantId: agentContext.tenantId,
            userId: agentContext.userId,
            agentId: agentContext.agentId,
            sessionId,
            taskId: agentContext.taskId,
            chatId,
            channelId,
            source: input.source,
            workflowName,
            prompt: content.text ?? '',
          }),
      })
    }
    if (input.source === 'api') {
      return runner.runWorkflow(agentContext, content, workflowName, {
        chatId,
        channelId,
      })
    }
    return runWithWorkflowExecuteStage({
      agent,
      agentContext,
      chatId,
      channelId,
      sessionId,
      workflowName: normalizeVisibleWorkflowName(agent, workflowName),
      run: () =>
        runCallableWorkflowAsReply({
          tenantId: agentContext.tenantId,
          userId: agentContext.userId,
          agentId: agentContext.agentId,
          sessionId,
          taskId: agentContext.taskId,
          chatId,
          channelId,
          source: input.source,
          workflowName: normalizeVisibleWorkflowName(agent, workflowName),
          prompt: content.text ?? '',
        }),
    })
  }

  // Detect workflow state from logs (not session.data)
  const wfLog = getClawWorkflowStore().workflowLog.findLatestPausedBySession({
    tenantId: agentContext.tenantId,
    userId: agentContext.userId,
    agentId: agent.id,
    sessionId,
  })
  const wfMode: WorkflowMode = wfLog ? 'paused' : 'idle'
  const wfState: SessionWorkflowData = {
    mode: wfMode,
    currentWorkflowName: wfLog?.workflow_name ?? '',
    stack: [],
  }
  const userText = content.text ?? ''
  let reviewDecision: 'approved' | 'rejected' | 'cancelled' | null = null
  if (wfLog && userText.trim()) {
    reviewDecision = await resolveProgramerPendingReviewDecision({
      agent,
      tenantId: agentContext.tenantId,
      userId: agentContext.userId,
      sessionId,
      userText,
      source: input.source,
    })
  }
  const action = await detectIntent(agent, agentContext, userText, wfState)

  logger.info({ action, wfMode: wfState.mode }, 'workflow action detected')

  if (action === 'chat') {
    return processMessage(
      agent,
      chatId,
      content,
      'default',
      channelId,
      agentContext.taskId,
      sessionId,
      agentContext
    )
  }

  if (action.type === 'start_workflow') {
    return runWithWorkflowExecuteStage({
      agent,
      agentContext,
      chatId,
      channelId,
      sessionId,
      workflowName: action.workflowName,
      run: () =>
        runCallableWorkflowAsReply({
          tenantId: agentContext.tenantId,
          userId: agentContext.userId,
          agentId: agentContext.agentId,
          sessionId,
          taskId: agentContext.taskId,
          chatId,
          channelId,
          source: input.source,
          workflowName: normalizeVisibleWorkflowName(
            agent,
            action.workflowName
          ),
          prompt: userText,
        }),
    })
  }

  if (action.type === 'continue_workflow') {
    // Paused workflow log stays frozen. Clone: start a new execution that inherits
    // the old log's runtime via sourceWorkflowLogId.
    const log = getClawWorkflowStore().workflowLog.findLatestPausedBySession({
      tenantId: agentContext.tenantId,
      userId: agentContext.userId,
      agentId: agent.id,
      sessionId,
    })
    if (!log) {
      logger.warn('continue_workflow without paused workflow log, falling back')
      return processMessage(
        agent,
        chatId,
        content,
        'default',
        channelId,
        agentContext.taskId,
        sessionId,
        agentContext
      )
    }
    const continuationWorkflowName = getProgramerContinuationWorkflowName({
      agent,
      tenantId: agentContext.tenantId,
      userId: agentContext.userId,
      sessionId,
      logId: log.id,
      fallback: normalizeVisibleWorkflowName(agent, log.workflow_name),
    })
    if (!continuationWorkflowName) {
      setWorkflowIdle(sessionId)
      return {
        type: 'completed',
        text: '已取消本次审核。',
        dbContent: {
          role: 'assistant',
          text: '已取消本次审核。',
          source:
            input.source === 'session' && (input.channelId ?? 0) === 0
              ? 'web'
              : 'channel',
          timestamp: String(Date.now()),
        },
      } satisfies AgentLoopCompletedResult
    }
    return runWithWorkflowExecuteStage({
      agent,
      agentContext,
      chatId,
      channelId,
      sessionId,
      workflowName: continuationWorkflowName,
      run: () =>
        runCallableWorkflowAsReply({
          tenantId: agentContext.tenantId,
          userId: agentContext.userId,
          agentId: agent.id,
          sessionId,
          taskId: agentContext.taskId,
          chatId,
          channelId,
          source: input.source,
          workflowName: continuationWorkflowName,
          prompt: content.text ?? '',
          sourceWorkflowLogId: log.id,
          asksChoice: reviewDecision ?? undefined,
        }),
    })
  }

  if (action.type === 'terminate_workflow') {
    setWorkflowIdle(sessionId)
    const userLang = await getUserLang(agent.tenantId, agentContext.userId)
    const isZh = userLang !== 'en-US'
    const workflowName = wfState.currentWorkflowName
    const prefix = workflowName
      ? `(${isZh ? '已退出工作流' : 'Exited workflow'}: ${workflowName})\n\n`
      : ''
    return processMessage(
      agent,
      chatId,
      { ...content, text: prefix + (content.text ?? '') },
      'default',
      channelId,
      agentContext.taskId,
      sessionId,
      agentContext
    )
  }

  if (action.type === 'restore_previous_workflow') {
    const restoredContext = popWorkflowStack(sessionId)
    if (!restoredContext) {
      logger.warn('restore_previous_workflow without stack, falling back')
      return processMessage(
        agent,
        chatId,
        content,
        'default',
        channelId,
        agentContext.taskId,
        sessionId,
        agentContext
      )
    }
    return runner.resumeWorkflow(
      agentContext,
      restoredContext.workflowName,
      restoredContext,
      content,
      chatId,
      channelId
    )
  }

  return processMessage(
    agent,
    chatId,
    content,
    'default',
    channelId,
    agentContext.taskId,
    sessionId,
    agentContext
  )
}
