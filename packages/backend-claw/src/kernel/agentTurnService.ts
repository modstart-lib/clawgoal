import type { AgentContext } from '../../../backend/src/model/types.js'
import { getUserLang } from '../../../backend/src/locale/index.js'
import { agentManager } from '../agent/index.js'
import { createNewSession } from '../storage/sessionManager.js'
import type { Agent, ClawMessage } from '../types/index.js'
import {
  isAgentLoopControl,
  popPendingAsksState,
  resumeFromAsks,
} from './model.js'
import { runWorkflowCoordinator } from './workflowCoordinator.js'
import { getAgentLogger } from '../utils/logger.js'
import type { AgentMessageContent } from '../storage/store/types.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { clawDb } from '../storage/store/index.js'

/**
 * Discriminated union of all possible sources from which an agent turn can be initiated.
 *
 * - `session` — Interactive session (e.g. chat UI).
 * - `task` — Background task job.
 * - `cron` — Cron-triggered execution.
 * - `api` — Direct API call (e.g. test harness, webhook).
 * - `webhook` — External webhook trigger.
 */
export type TurnSource = 'session' | 'task' | 'cron' | 'api' | 'webhook'

/**
 * Input parameters for {@link handleAgentTurn}.
 *
 * All parameters are required unless marked optional.
 * `tenantId` and `userId` must come from the authenticated request context —
 * they are NEVER defaulted.
 */
export interface AgentTurnInput {
  /** Source identifier used for routing and logging (see {@link TurnSource}). */
  source: TurnSource
  /** Corp/tenant id for multi-tenant data isolation. */
  tenantId: number
  /** ID of the user who triggered the turn. */
  userId: number
  /** ID of the agent that will process the turn. */
  agentId: number
  /** Existing session id to resume; if omitted, a new session is created. */
  sessionId?: number
  /** Task grouping id (web UI sends this for message persistence). */
  taskId?: number
  /** Channel id when the message originates from a channel (e.g. Discord, Telegram). */
  channelId?: number
  /** Chat grouping id for conversation history scoping. */
  chatId?: number
  /** The incoming message content (text and/or image). */
  content: ClawMessage
  /** Additional context fields forwarded to the agent execution context. */
  context?: Record<string, unknown>
  /** Pre-selected workflow name; if omitted the intent detector will route. */
  workflowName?: string
}

/**
 * Result of a single agent turn.
 *
 * - `completed` — The agent produced a final text response.
 * - `paused` — Execution paused (asks/review required, or max rounds reached).
 * - `aborted` — Execution was aborted by the user.
 * - `failed` — An unrecoverable error occurred.
 */
export type AgentTurnResult =
  | {
      type: 'completed'
      text: string
      sessionId: number
      dbContent?: AgentMessageContent
    }
  | {
      type: 'paused'
      reason: 'asks' | 'review' | 'maxRounds'
      sessionId: number
    }
  | { type: 'aborted'; text: string; sessionId: number }
  | { type: 'failed'; error: string; sessionId: number }

function resolveAgent(agentId: number): Agent | undefined {
  const agent = agentManager.get(agentId)
  if (agent) return agent
  return agentManager.listAll().find((item) => item.roleName === 'supervisor')
}

function extractWorkflowAskAnswer(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return lines[lines.length - 1] ?? text.trim()
}

function resolveWorkflowAskChoice(
  logData: string,
  text: string
): string | null {
  const data = safeJsonParse(logData, {} as any, 'claw.workflow.pausedData')
  const asksNode = (Array.isArray(data.nodes) ? data.nodes : []).find(
    (node: any) => node.type === 'Asks' && node.properties?.status === 'pause'
  )
  if (!asksNode) return null
  const options = Array.isArray(asksNode.properties?.runData?.options)
    ? asksNode.properties.runData.options
    : asksNode.properties?.data?.options
  if (!Array.isArray(options) || options.length === 0) return null

  const answer = extractWorkflowAskAnswer(text)
  const lowerAnswer = answer.toLowerCase()
  const numeric = answer.match(/^[①②③④⑤1-9]/)
  if (numeric) {
    const idx = '①②③④⑤'.indexOf(answer[0]!)
    const optionIndex = idx >= 0 ? idx : Number(answer[0]) - 1
    const option = options[optionIndex]
    if (option?.id) return String(option.id)
  }

  const matched = options.find((option: any) => {
    const id = String(option?.id ?? '').trim()
    const label = String(option?.label ?? '').trim()
    return id === answer || label.toLowerCase() === lowerAnswer
  })
  return matched?.id ? String(matched.id) : null
}

async function tryResumePausedClawWorkflow(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  chatId: number
  channelId: number
  taskId?: number
  text?: string
}): Promise<boolean> {
  if (!input.text?.trim()) return false
  const log = getClawWorkflowStore().workflowLog.findLatestPausedBySession({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    sessionId: input.sessionId,
  })
  if (!log) return false
  const hasPendingProgramerAudit = clawDb
    .listAgentAudits(input.tenantId, input.userId, {
      agentId: input.agentId,
      sessionId: input.sessionId,
      status: 'pending',
      limit: 5,
    })
    .some((item) => {
      const content = safeJsonParse(
        item.content,
        {} as Record<string, unknown>,
        'agentTurnService.programerAudit'
      )
      return content.type === 'programer' || Array.isArray(content.reviewRefs)
    })
  if (hasPendingProgramerAudit) return false
  const choice = resolveWorkflowAskChoice(log.data, input.text)
  if (!choice) return false
  const { resumeClawWorkflow } = await import('./clawWorkflowService.js')
  await resumeClawWorkflow({
    tenantId: input.tenantId,
    userId: input.userId,
    logId: log.id,
    choice,
    agentId: input.agentId,
    sessionId: input.sessionId,
    chatId: input.chatId,
    taskId: input.taskId,
    outputSource: input.channelId === 0 ? 'web' : 'channel',
  })
  return true
}

export async function handleAgentTurn(
  input: AgentTurnInput
): Promise<AgentTurnResult> {
  const agent = resolveAgent(input.agentId)
  if (!agent) {
    return {
      type: 'failed',
      error: `Agent not found: ${input.agentId}`,
      sessionId: 0,
    }
  }

  const chatId = input.chatId ?? 0
  const channelId = input.channelId ?? 0
  const sessionId =
    input.sessionId && input.sessionId > 0
      ? input.sessionId
      : createNewSession(
          input.tenantId,
          input.userId,
          agent.id,
          channelId,
          '',
          input.content.text ?? ''
        )

  const agentLog = getAgentLogger(agent.roleName, agent.id, String(sessionId))

  const agentContext: AgentContext = {
    logger: agentLog,
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: agent.id,
    sessionId,
    source: input.source,
    ...(input.taskId ? { taskId: input.taskId } : {}),
    ...(input.context ?? {}),
  } as AgentContext

  try {
    const pausedWorkflow =
      getClawWorkflowStore().workflowLog.findLatestPausedBySession({
        tenantId: input.tenantId,
        userId: input.userId,
        agentId: agent.id,
        sessionId,
      })
    if (
      input.source !== 'api' &&
      pausedWorkflow &&
      input.content.text?.trim()
    ) {
      const response = await runWorkflowCoordinator({
        agent,
        agentContext,
        content: input.content,
        chatId,
        channelId,
        sessionId,
        source: input.source,
      })
      if (isAgentLoopControl(response) && response.type === 'paused') {
        return { type: 'paused', reason: response.reason, sessionId }
      }
      if (isAgentLoopControl(response) && response.type === 'aborted') {
        const userLang = await getUserLang(input.tenantId, input.userId)
        const text =
          userLang === 'en-US' ? 'Task aborted by user' : '任务已被用户中止'
        return { type: 'aborted', text, sessionId }
      }
      if (
        response &&
        typeof response === 'object' &&
        'type' in response &&
        response.type === 'completed'
      ) {
        return {
          type: 'completed',
          text: response.text,
          sessionId,
          dbContent: response.dbContent,
        }
      }
      return { type: 'completed', text: String(response ?? ''), sessionId }
    }

    if (input.workflowName && !agent.config.agents?.[input.workflowName]) {
      const { runClawWorkflow } = await import('./clawWorkflowService.js')
      const result = await runClawWorkflow({
        tenantId: input.tenantId,
        userId: input.userId,
        agentId: agent.id,
        sessionId,
        taskId: input.taskId,
        chatId,
        workflowName: input.workflowName,
        outputSource:
          input.source === 'session' && channelId === 0 ? 'web' : 'channel',
        inputs:
          input.context?.workflowInputs &&
          typeof input.context.workflowInputs === 'object'
            ? (input.context.workflowInputs as Record<string, unknown>)
            : {},
      })
      if (result.status === 'paused') {
        return { type: 'paused', reason: 'asks', sessionId }
      }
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
        input.source === 'session' && channelId === 0 ? 'web' : 'channel'
      const dbContent: AgentMessageContent = {
        role: 'assistant',
        text: result.summary,
        workflow: {
          name: result.workflowName,
          title: result.workflowTitle,
          status: result.status === 'running' ? 'running' : 'success',
          logId: result.logId || undefined,
          summary: result.summary,
        },
        source: messageSource,
        timestamp: String(Date.now()),
      }
      return { type: 'completed', text, sessionId, dbContent }
    }

    const resumedWorkflow = await tryResumePausedClawWorkflow({
      tenantId: input.tenantId,
      userId: input.userId,
      agentId: agent.id,
      sessionId,
      chatId,
      channelId,
      taskId: input.taskId,
      text: input.content.text,
    })
    if (resumedWorkflow) {
      return { type: 'paused', reason: 'asks', sessionId }
    }

    const pendingAsks = popPendingAsksState(sessionId)
    const response = pendingAsks
      ? await resumeFromAsks(
          pendingAsks,
          input.content.text ?? '',
          agentContext
        )
      : await runWorkflowCoordinator({
          agent,
          agentContext,
          content: input.content,
          chatId,
          channelId,
          sessionId,
          source: input.source,
          workflowName: input.workflowName,
        })

    if (isAgentLoopControl(response) && response.type === 'paused') {
      return { type: 'paused', reason: response.reason, sessionId }
    }
    if (isAgentLoopControl(response) && response.type === 'aborted') {
      const userLang = await getUserLang(input.tenantId, input.userId)
      const text =
        userLang === 'en-US' ? 'Task aborted by user' : '任务已被用户中止'
      return { type: 'aborted', text, sessionId }
    }
    if (
      response &&
      typeof response === 'object' &&
      'type' in response &&
      response.type === 'completed'
    ) {
      return {
        type: 'completed',
        text: response.text,
        sessionId,
        dbContent: response.dbContent,
      }
    }
    return { type: 'completed', text: response, sessionId }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    return { type: 'failed', error, sessionId }
  }
}
