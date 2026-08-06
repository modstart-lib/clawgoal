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
import { generateId } from '../../../backend/src/utils/utils.js'
import { eventBus } from '../event/eventBus.js'
import { answerExternalAgentAsk } from './externalAgentAsk.js'
import { clawDb } from '../storage/store/index.js'
import type { AiExecutorInfo } from '../storage/store/types.js'
import { resolveWorkspaceHostControllerById } from '../workspaceHost/controller.js'
import { writeSessionLogEvent } from '../storage/store/sessionLogWriter.js'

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

  const answerLines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const answer = extractWorkflowAskAnswer(text)
  const numeric = answer.match(/^[①②③④⑤1-9]/)
  if (numeric) {
    const idx = '①②③④⑤'.indexOf(answer[0]!)
    const optionIndex = idx >= 0 ? idx : Number(answer[0]) - 1
    const option = options[optionIndex]
    const optionValue = option?.id ?? option?.value
    if (optionValue) return String(optionValue)
  }

  const matched = options.find((option: any) => {
    const id = String(option?.id ?? '').trim()
    const value = String(option?.value ?? '').trim()
    const label = String(option?.label ?? '').trim()
    return answerLines.some(
      (line) => line === id || line === value || line === label
    )
  })
  const matchedValue = matched?.id ?? matched?.value
  return matchedValue ? String(matchedValue) : null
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

interface AgentTurnRuntime {
  agent: Agent
  agentContext: AgentContext
  chatId: number
  channelId: number
  sessionId: number
}

export type ExternalAgentVisibleLog = {
  kind: 'prompt' | 'think' | 'model' | 'output'
  title: string
  content: string
  appendToOutput: boolean
} | null

export function normalizeExternalAgentToolLog(
  log: Record<string, unknown>
): ExternalAgentVisibleLog {
  const packetType = typeof log.type === 'string' ? log.type : ''
  const contentType = typeof log.contentType === 'string' ? log.contentType : ''
  const content = typeof log.content === 'string' ? log.content : ''
  const text = typeof log.text === 'string' ? log.text : ''

  if (packetType === 'thought' && text) {
    return {
      kind: 'think',
      title: 'Thinking',
      content: text,
      appendToOutput: false,
    }
  }
  if (packetType === 'output' && text) {
    return {
      kind: 'output',
      title: 'Output',
      content: text,
      appendToOutput: true,
    }
  }
  if (contentType === 'prompt' && content) {
    return {
      kind: 'prompt',
      title: 'Prompt',
      content,
      appendToOutput: false,
    }
  }
  if (contentType === 'think' && content) {
    return {
      kind: 'think',
      title: 'Thinking',
      content,
      appendToOutput: false,
    }
  }
  if (contentType === 'model' && content) {
    return {
      kind: 'model',
      title: 'Model',
      content,
      appendToOutput: false,
    }
  }
  if (!contentType && !packetType) {
    const output = text || content
    if (output) {
      return {
        kind: 'output',
        title: 'Output',
        content: output,
        appendToOutput: true,
      }
    }
  }
  if (contentType === 'output') {
    const output = text || content
    if (output) {
      return {
        kind: 'output',
        title: 'Output',
        content: output,
        appendToOutput: true,
      }
    }
  }
  return null
}

interface AgentTurnStrategy {
  run(
    input: AgentTurnInput,
    runtime: AgentTurnRuntime
  ): Promise<AgentTurnResult>
}

function parseAiExecutors(raw: string | null | undefined): AiExecutorInfo[] {
  if (!raw) return []
  return safeJsonParse(raw, [], 'externalAgent.aiExecutors') as AiExecutorInfo[]
}

function resolveAiExecutorModel(
  aiExecutor: AiExecutorInfo,
  model: string
): string {
  const selectedModel = model.trim() || 'default'
  const models =
    aiExecutor.models && aiExecutor.models.length > 0
      ? aiExecutor.models
      : [{ name: 'default', title: 'default', enable: true }]
  const isUnrestricted = models.some((item) => item.name === 'default')
  const enabledModels = models.filter((item) => item.enable !== false)
  const effectiveModel =
    !isUnrestricted && selectedModel === 'default' && enabledModels.length > 0
      ? enabledModels[0]!.name
      : selectedModel
  if (isUnrestricted) return effectiveModel
  const modelInfo = models.find((item) => item.name === effectiveModel)
  if (!modelInfo) {
    const available = enabledModels.map((item) => item.name).join(', ')
    throw new Error(
      `Model "${selectedModel}" not found. Available: ${available || '(none)'}`
    )
  }
  if (modelInfo.enable === false) {
    throw new Error(`Model "${selectedModel}" is disabled.`)
  }
  return effectiveModel
}

class ExternalAgentToolTurnStrategy implements AgentTurnStrategy {
  async run(
    input: AgentTurnInput,
    runtime: AgentTurnRuntime
  ): Promise<AgentTurnResult> {
    const { agent, agentContext, chatId, channelId, sessionId } = runtime
    const externalConfig = agent.externalConfig
    if (!externalConfig) {
      return {
        type: 'failed',
        error: 'External agent config is missing.',
        sessionId,
      }
    }

    if (!externalConfig.workdir.trim()) {
      return {
        type: 'failed',
        error: 'External agent workdir is required.',
        sessionId,
      }
    }

    const toolCallId = generateId()
    const startedAt = Date.now()
    const outputChunks: string[] = []
    const runSessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    let aiExecutorSessionId = ''
    const messageSource =
      input.source === 'session' && channelId === 0 ? 'web' : 'channel'
    const emitChatId = messageSource === 'web' ? 0 : chatId

    const emitProgress = (
      title: string,
      status: 'running' | 'success' | 'error',
      content: string,
      meta?: Record<string, unknown>
    ) => {
      void eventBus.emit('claw:tool:progress', {
        agentId: agent.id,
        chatId: emitChatId,
        sessionId,
        toolName: 'externalAgent',
        toolCallId,
        stepId: generateId(),
        stepTitle: title,
        stepStatus: status,
        stepContent: content,
        meta,
      })
    }

    // 累积外部 agent 的完整执行输出，作为单条流式文本消息广播给聊天界面
    let streamText = ''
    const emitStream = (text: string, done = false, error = false) => {
      void eventBus.emit('claw:externalAgent:stream', {
        agentId: agent.id,
        chatId: emitChatId,
        channelId,
        sessionId,
        toolCallId,
        msgId: `ext-${toolCallId}`,
        text,
        done,
        error,
      })
    }
    const appendStream = (content: string, isThink: boolean) => {
      const chunk = isThink ? `> ${content}` : content
      streamText = streamText ? `${streamText}\n\n${chunk}` : chunk
      emitStream(streamText)
    }

    void eventBus.emit('claw:session:running', {
      agentId: agent.id,
      sessionId,
      running: true,
    })
    void eventBus.emit('claw:tool:start', {
      agentId: agent.id,
      chatId: emitChatId,
      sessionId,
      toolName: 'externalAgent',
      toolCallId,
      channelId,
      params: {
        action: 'run',
        reasoning: externalConfig.aiExecutorName,
        workspaceHostId: externalConfig.workspaceHostId,
        workdir: externalConfig.workdir,
      },
    })
    // 先广播空文本占位，让聊天界面立即出现一条 assistant 消息，随后流式填充
    emitStream('')

    try {
      const resolved = await resolveWorkspaceHostControllerById(
        input.tenantId,
        input.userId,
        externalConfig.workspaceHostId
      )
      if (resolved.error) throw new Error(resolved.error)

      const aiExecutors = parseAiExecutors(resolved.row.ai_executors)
      const aiExecutor = aiExecutors.find(
        (item) => item.name === externalConfig.aiExecutorName
      )
      if (!aiExecutor) {
        const available = aiExecutors.map((item) => item.name).join(', ')
        throw new Error(
          `AiExecutor "${externalConfig.aiExecutorName}" not found. Available: ${available || '(none)'}`
        )
      }
      if (aiExecutor.enable === false) {
        throw new Error(
          `AiExecutor "${externalConfig.aiExecutorName}" is disabled.`
        )
      }

      const effectiveModel = resolveAiExecutorModel(
        aiExecutor,
        externalConfig.defaultModel
      )
      const previousSession = this.resolvePreviousSession(
        sessionId,
        externalConfig
      )
      aiExecutorSessionId = previousSession

      emitProgress('Session', 'success', previousSession || runSessionId, {
        sessionId: runSessionId,
      })

      const sent = await resolved.controller.sendExecute(runSessionId, {
        name: externalConfig.aiExecutorName,
        prompt: input.content.text ?? '',
        cwd: externalConfig.workdir,
        model: effectiveModel,
        sessionContinueId: previousSession || undefined,
        tenantId: input.tenantId,
        userId: input.userId,
        agentId: agent.id,
        chatId,
        channelId,
        sessionId,
        agentLogger: agentContext.logger,
      })
      if (!sent) {
        throw new Error(
          `Failed to send task to workspaceHost "${resolved.row.title}".`
        )
      }

      await resolved.controller.waitForSession(
        runSessionId,
        (event) => {
          if (event.aiExecutorSessionId) {
            aiExecutorSessionId = event.aiExecutorSessionId
          }
          if (event.type === 'started') {
            emitProgress('Started', 'success', externalConfig.aiExecutorName)
            return
          }
          if (event.type === 'log' && event.log) {
            this.handleLog(
              event.log,
              outputChunks,
              emitProgress,
              appendStream,
              {
                sessionId,
                toolCallId,
              }
            )
            return
          }
          if (event.type === 'success') {
            if (event.message) {
              outputChunks.push(event.message)
              appendStream(event.message, false)
            }
            emitProgress('Completed', 'success', event.message ?? '')
            emitStream(streamText, true)
          }
        },
        10 * 60 * 60 * 1_000
      )

      this.persistPreviousSession(
        sessionId,
        externalConfig,
        aiExecutorSessionId
      )
      const text =
        outputChunks.join('').trim() ||
        `AiExecutor "${externalConfig.aiExecutorName}" completed.`
      void eventBus.emit('claw:tool:end', {
        agentId: agent.id,
        chatId: emitChatId,
        sessionId,
        toolName: 'externalAgent',
        toolCallId,
        success: true,
        durationMs: Date.now() - startedAt,
        result: text,
        channelId,
      })
      return {
        type: 'completed',
        text,
        sessionId,
        dbContent: {
          role: 'assistant',
          text,
          source: messageSource,
          timestamp: String(Date.now()),
        },
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      emitProgress('Failed', 'error', msg)
      emitStream(streamText || msg, true, true)
      void eventBus.emit('claw:tool:end', {
        agentId: agent.id,
        chatId: emitChatId,
        sessionId,
        toolName: 'externalAgent',
        toolCallId,
        success: false,
        durationMs: Date.now() - startedAt,
        result: msg,
        channelId,
      })
      return { type: 'failed', error: msg, sessionId }
    } finally {
      void eventBus.emit('claw:session:running', {
        agentId: agent.id,
        sessionId,
        running: false,
      })
    }
  }

  private handleLog(
    log: Record<string, unknown>,
    outputChunks: string[],
    emitProgress: (
      title: string,
      status: 'running' | 'success' | 'error',
      content: string,
      meta?: Record<string, unknown>
    ) => void,
    appendStream: (content: string, isThink: boolean) => void,
    logContext: { sessionId: number; toolCallId: string }
  ): void {
    const visible = normalizeExternalAgentToolLog(log)
    if (!visible) {
      writeSessionLogEvent(logContext.sessionId, {
        type: 'log',
        ts: new Date().toISOString(),
        level: 'debug',
        msg: 'external_agent_tool_ignored_log',
        data: {
          toolCallId: logContext.toolCallId,
          log,
        },
      })
      return
    }
    writeSessionLogEvent(logContext.sessionId, {
      type: 'log',
      ts: new Date().toISOString(),
      level: 'info',
      msg: 'external_agent_tool_visible_log',
      data: {
        toolCallId: logContext.toolCallId,
        kind: visible.kind,
        title: visible.title,
        content: visible.content,
        raw: log,
      },
    })
    if (visible.appendToOutput) outputChunks.push(visible.content)
    emitProgress(visible.title, 'success', visible.content)
    // 仅累积输出与思考内容作为流信息（prompt/model 等元信息不展示）
    if (visible.kind === 'output' || visible.kind === 'think') {
      appendStream(visible.content, visible.kind === 'think')
    }
  }

  private resolvePreviousSession(
    sessionId: number,
    config: NonNullable<Agent['externalConfig']>
  ): string {
    if (sessionId <= 0) return ''
    const data = clawDb.getSessionData(sessionId)
    const saved = data['_externalAgent']
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return ''
    const item = saved as Record<string, unknown>
    const sameTarget =
      Number(item['workspaceHostId']) === config.workspaceHostId &&
      item['aiExecutorName'] === config.aiExecutorName &&
      item['workdir'] === config.workdir
    if (!sameTarget) return ''
    return typeof item['aiExecutorSessionId'] === 'string'
      ? item['aiExecutorSessionId']
      : ''
  }

  private persistPreviousSession(
    sessionId: number,
    config: NonNullable<Agent['externalConfig']>,
    aiExecutorSessionId: string
  ): void {
    if (sessionId <= 0 || !aiExecutorSessionId) return
    const data = clawDb.getSessionData(sessionId)
    clawDb.updateSessionData(sessionId, {
      ...data,
      _externalAgent: {
        workspaceHostId: config.workspaceHostId,
        aiExecutorName: config.aiExecutorName,
        workdir: config.workdir,
        aiExecutorSessionId,
      },
    })
  }
}

const externalAgentToolTurnStrategy = new ExternalAgentToolTurnStrategy()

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

  const runtime: AgentTurnRuntime = {
    agent,
    agentContext,
    chatId,
    channelId,
    sessionId,
  }
  if (agent.agentType === 'externalTool') {
    // 外部 agent 反问回答：若该会话有挂起的反问，消息文本作为回答回传给外部执行器，
    // 不触发新的执行（渠道端用户直接回复序号/选项文字即可回答反问）
    const askText = input.content.text ?? ''
    if (
      sessionId > 0 &&
      askText.trim() &&
      answerExternalAgentAsk(agent.id, sessionId, '', askText.trim())
    ) {
      return { type: 'completed', text: '', sessionId }
    }
    return externalAgentToolTurnStrategy.run(input, runtime)
  }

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
