/**
 * Task Executor — 直接从 claw_task 中拉取 ready 状态任务执行。
 *
 * 并发控制：同一工作主机 + 工作目录同时只执行一个任务。
 * 执行流程：
 *   1. 事件驱动（task:updated status=ready）+ 启动时轻扫历史 ready 任务
 *   2. 按 taskId 主动创建会话并执行；启动补偿时才扫描 ready 队列
 *   3. 将 claw_task 状态改为 running
 *   4. 通过 AgentTurnService 统一执行一轮 Agent turn
 *   5. 根据结构化结果更新 claw_task 状态
 */

import { agentManager } from '../agent/index.js'
import { eventBus } from '../event/eventBus.js'
import { createLogger } from '../kernel/logger.js'
import { clawDb } from '../storage/store/index.js'
import { createNewSession } from '../storage/sessionManager.js'
import { clawMessage } from '../types/index.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { modelCall } from '../../../backend/src/model/model/index.js'
import { getModelConfigList } from '../../../backend/src/utils/setting.js'
import { handleAgentTurn } from '../kernel/agentTurnService.js'
import type { Agent } from '../types/index.js'

const logger = createLogger('task-executor')

/** taskId → true，记录当前正在执行的任务 */
const runningTasks = new Set<number>()

/** agentId → taskId，用于 message:outgoing 回调时定位 */
const agentRunningTask = new Map<number, number>()

/** workspaceHostId/path → taskId，工作路径串行锁 */
const workspacePathRunningTask = new Map<string, number>()

/** taskId → workspaceHostId/path，用于任务结束释放锁 */
const taskWorkspacePathKey = new Map<number, string>()

/** taskId → 元数据，供结果提取使用 */
const taskMeta = new Map<
  number,
  {
    title: string
    description: string | null
    tenantId: number
    userId: number
  }
>()

let executing = false
let pendingExecute = false
let executorStarted = false

function normalizeWorkspacePath(cwd: string): string {
  return cwd.trim().replace(/[\\/]+$/, '')
}

function getAgentWorkspacePathKey(agent: Agent): string {
  const param = (agent.param ?? {}) as Record<string, unknown>
  const workdir = String(param.workdir ?? param.codespace ?? '').trim() || '-'
  const workspaceHost = String(param.workspaceHost ?? '-1').trim() || '-1'
  return `${workspaceHost}:${normalizeWorkspacePath(workdir)}`
}

async function executeReadyTasks(): Promise<void> {
  if (executing) {
    pendingExecute = true
    return
  }
  executing = true
  try {
    await _doExecute()
  } finally {
    executing = false
    if (pendingExecute) {
      pendingExecute = false
      executeReadyTasks().catch((err) => {
        logger.error({ err }, 'executor: error in pending execute')
      })
    }
  }
}

async function _doExecute(): Promise<void> {
  let readyTasks
  try {
    readyTasks = clawDb.findReadyTasksWithAgent()
  } catch (err) {
    logger.error({ err }, 'executor: findReadyTasksWithAgent failed')
    return
  }

  if (readyTasks.length === 0) return

  const activeAgents = agentManager.listActive()
  const activeById = new Map(activeAgents.map((a) => [a.id, a]))

  const dispatchedWorkspaceKeys = new Set<string>()

  for (const task of readyTasks) {
    const agent = task.agent_id ? activeById.get(task.agent_id) : undefined
    const workspaceKey = agent
      ? getAgentWorkspacePathKey(agent)
      : `task:${task.id}`
    if (dispatchedWorkspaceKeys.has(workspaceKey)) continue
    if (await startReadyTask(task.id, activeById))
      dispatchedWorkspaceKeys.add(workspaceKey)
  }
}

async function executeTaskById(taskId: number): Promise<void> {
  const activeAgents = agentManager.listActive()
  const activeById = new Map(activeAgents.map((a) => [a.id, a]))
  await startReadyTask(taskId, activeById)
}

async function startReadyTask(
  taskId: number,
  activeById: Map<number, Agent>
): Promise<boolean> {
  const task = clawDb.findTaskById(taskId)
  if (!task || task.status !== 'ready' || !task.agent_id) return false
  if (runningTasks.has(task.id)) return false

  if (!clawDb.isTaskNeedsMet(task)) {
    logger.debug(`executor: task id=${task.id} dependencies not met, skip`)
    return false
  }

  const agent = activeById.get(task.agent_id)
  if (!agent) {
    logger.debug(
      `executor: agent id=${task.agent_id} not active, skip task id=${task.id}`
    )
    return false
  }

  const workspacePathKey = getAgentWorkspacePathKey(agent)
  if (workspacePathRunningTask.has(workspacePathKey)) {
    logger.debug(
      `executor: workspace path ${workspacePathKey} already running, skip task id=${task.id}`
    )
    return false
  }

  logger.info(`executor: executing task id=${task.id} agent="${agent.title}"`)

  // 清空旧日志，准备新一轮执行
  clawDb.clearTaskLogs(task.id)

  // 创建或复用 session
  let sessionId = task.session_id ?? 0
  if (sessionId === 0) {
    sessionId = createNewSession(
      agent.tenantId,
      agent.userId,
      agent.id,
      0,
      task.title || '',
      task.description || task.title || ''
    )
    clawDb.updateTask(task.id, { sessionId })
    clawDb.updateSessionData(sessionId, {
      taskId: task.id,
      taskMission: task.description || task.title || '',
    })
  }

  clawDb.updateTaskStatus(task.id, 'running')
  clawDb.updateTask(task.id, { startAt: new Date().toISOString() })
  eventBus.emit('claw:task:updated', { taskId: task.id, status: 'running' })

  runningTasks.add(task.id)
  agentRunningTask.set(agent.id, task.id)
  workspacePathRunningTask.set(workspacePathKey, task.id)
  taskWorkspacePathKey.set(task.id, workspacePathKey)
  taskMeta.set(task.id, {
    title: task.title,
    description: task.description,
    tenantId: agent.tenantId,
    userId: agent.userId,
  })

  const parentTaskId =
    task.parent_id && task.parent_id > 0 ? task.parent_id : task.id
  const content = clawMessage.text(
    task.status_remark ?? task.description ?? task.title
  )

  // 任务执行器直接调用 AgentTurnService，需主动补齐首条任务消息，
  // 以便会话历史和 Web 聊天都能还原本次任务的起因。
  eventBus.emit('claw:message:incoming', {
    agentId: agent.id,
    chatId: 0,
    content,
    userId: agent.userId,
    messageId: task.id,
    timestamp: new Date(),
    channelId: 0,
    source: 'task_job',
    sessionId,
    taskId: parentTaskId,
  })

  runTaskTurn(task.id, agent, sessionId, parentTaskId, content).catch((err) => {
    logger.error({ err, taskId: task.id }, 'executor: task turn failed')
  })
  return true
}

async function runTaskTurn(
  taskId: number,
  agent: Agent,
  sessionId: number,
  parentTaskId: number,
  content: ReturnType<typeof clawMessage.text>
): Promise<void> {
  const result = await handleAgentTurn({
    source: 'task',
    tenantId: agent.tenantId,
    userId: agent.userId,
    agentId: agent.id,
    sessionId,
    taskId: parentTaskId,
    channelId: 0,
    chatId: 0,
    content,
    workflowName: agent.roleName === 'programer' ? 'coder' : undefined,
  })
  const agentContext = {
    logger,
    tenantId: agent.tenantId,
    userId: agent.userId,
    agentId: agent.id,
    sessionId,
    taskId: parentTaskId,
  }
  const emitTaskReply = (text: string, isError = false) => {
    eventBus.emit('claw:message:outgoing', {
      agentId: agent.id,
      chatId: 0,
      content: clawMessage.text(text),
      userId: agent.userId,
      isError,
      channelId: 0,
      source: 'task_job',
      sessionId,
      agentContext,
    })
  }

  const meta = taskMeta.get(taskId)
  const finishRunning = () => {
    agentRunningTask.delete(agent.id)
    runningTasks.delete(taskId)
    const workspacePathKey = taskWorkspacePathKey.get(taskId)
    if (workspacePathKey) {
      workspacePathRunningTask.delete(workspacePathKey)
      taskWorkspacePathKey.delete(taskId)
    }
    taskMeta.delete(taskId)
  }

  if (result.type === 'paused') {
    logger.info(`executor: task id=${taskId} paused: ${result.reason}`)
    finishRunning()
    clawDb.updateTaskStatus(taskId, 'asking', result.reason)
    clawDb.updateTask(taskId, { processing: null })
    eventBus.emit('claw:task:updated', { taskId, status: 'asking' })
    return
  }

  if (result.type === 'failed') {
    finishRunning()
    logger.error(`executor: task id=${taskId} failed: ${result.error}`)
    emitTaskReply(result.error, true)
    clawDb.updateTaskStatus(taskId, 'failed', result.error)
    clawDb.updateTask(taskId, {
      result: result.error,
      processing: null,
      endAt: new Date().toISOString(),
    })
    eventBus.emit('claw:task:updated', { taskId, status: 'failed' })
    clawDb.checkAndPromoteQueuedSiblings(taskId)
    executeReadyTasks().catch(() => {})
    return
  }

  if (result.type === 'aborted') {
    finishRunning()
    emitTaskReply(result.text)
    clawDb.updateTaskStatus(taskId, 'canceled', result.text)
    clawDb.updateTask(taskId, {
      result: result.text,
      processing: null,
      endAt: new Date().toISOString(),
    })
    eventBus.emit('claw:task:updated', { taskId, status: 'canceled' })
    clawDb.checkAndPromoteQueuedSiblings(taskId)
    executeReadyTasks().catch(() => {})
    return
  }

  const reply = result.text
  finishRunning()
  emitTaskReply(reply)
  logger.info(`executor: task id=${taskId} completed, replyLen=${reply.length}`)
  clawDb.updateTaskStatus(taskId, 'completed', null)
  clawDb.updateTask(taskId, {
    result: reply,
    processing: null,
    endAt: new Date().toISOString(),
  })
  eventBus.emit('claw:task:updated', { taskId, status: 'completed' })

  const completedTask = clawDb.findTaskById(taskId)
  if (completedTask && completedTask.parent_id) {
    const parent = clawDb.findTaskById(completedTask.parent_id)
    if (parent) {
      const sc = safeJsonParse(
        parent.shared_content,
        {},
        'taskExecutor.sharedContent'
      ) as Record<string, unknown>
      sc[String(taskId)] = reply.slice(0, 2000)
      clawDb.updateTask(completedTask.parent_id, { sharedContent: sc })
    }
  }

  clawDb.checkAndPromoteQueuedSiblings(taskId)
  clawDb.checkAndAutoCompleteParent(taskId)
  executeReadyTasks().catch(() => {})

  if (meta) {
    extractTaskResult(
      taskId,
      meta.title,
      meta.description,
      reply,
      meta.tenantId,
      meta.userId
    ).catch((err) => {
      logger.warn({ err }, `extractTaskResult failed for task id=${taskId}`)
    })
  }
}

/** 使用 LLM 提取任务结果摘要 */
async function extractTaskResult(
  taskId: number,
  title: string,
  description: string | null,
  reply: string,
  tenantId: number,
  userId: number
): Promise<void> {
  try {
    const summaryResult = await modelCall({
      tenantId,
      userId,
      biz: 'Claw',
      bizId: String(taskId),
      modelConfigList: await getModelConfigList(userId, tenantId, 'default'),
      systemPrompt:
        'You are a task result extractor. Based on the task information and agent execution output, extract a concise task result summary. Keep it under 500 characters. Focus on what was actually accomplished.',
      userPrompt: `Task Title: ${title}\n${description ? `Task Description: ${description}\n` : ''}Execution Output:\n${reply.slice(0, 4000)}`,
      temperature: 0.3,
      maxRetry: 1,
    })
    const extracted = summaryResult.type === 'text' ? summaryResult.content : ''
    if (extracted) {
      clawDb.updateTask(taskId, { result: extracted })
      eventBus.emit('claw:task:updated', { taskId, status: 'completed' })
    }
  } catch (err) {
    logger.warn({ err }, `extractTaskResult: failed for task id=${taskId}`)
  }
}

export function startTaskExecutor(): void {
  if (executorStarted) {
    logger.warn('executor: already running, ignoring duplicate start')
    return
  }
  executorStarted = true

  executeReadyTasks().catch((err) => {
    logger.error({ err }, 'executor: error in startup executeReadyTasks')
  })

  // 监听 task:updated，任务变为 ready 时立即尝试执行
  eventBus.on('claw:task:updated', (evt) => {
    if (evt.status === 'ready') {
      if (evt.taskId) clawDb.checkAndPromoteQueuedChildren(evt.taskId)
      const runner = evt.taskId
        ? executeTaskById(evt.taskId)
        : executeReadyTasks()
      runner.catch((err) => {
        logger.error({ err }, 'executor: error on task:updated ready')
      })
    }
    if (
      evt.status === 'completed' ||
      evt.status === 'success' ||
      evt.status === 'failed'
    ) {
      executeReadyTasks().catch(() => {})
    }
  })

  // 监听 tool:progress，实时更新 task.processing 和 task.logs
  eventBus.on('claw:tool:progress', (evt) => {
    const taskId = agentRunningTask.get(evt.agentId)
    if (!taskId) return

    const processing = evt.stepTitle
      ? `${evt.stepTitle}${evt.stepContent ? ': ' + evt.stepContent.slice(0, 200) : ''}`
      : (evt.stepContent?.slice(0, 200) ?? '')

    clawDb.updateTask(taskId, { processing })
    eventBus.emit('claw:task:updated', { taskId, processing })

    if (processing) {
      clawDb.appendTaskLog(taskId, processing)
    }
  })

  // 监听 task:paused — asks tool 暂停执行
  eventBus.on('claw:task:paused', (evt) => {
    const taskId = agentRunningTask.get(evt.agentId)
    if (!taskId) return
    logger.info(`executor: task id=${taskId} paused waiting for user input`)
    agentRunningTask.delete(evt.agentId)
    runningTasks.delete(taskId)
    taskMeta.delete(taskId)
  })

  logger.info('executor: started (event-driven)')
}

export function stopTaskExecutor(): void {
  executorStarted = false
  logger.info('executor: stopped')
}
