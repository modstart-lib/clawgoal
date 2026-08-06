import { eventBus } from '../event/eventBus.js'
import { clawDb } from '../storage/store/index.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { createLogger } from './logger.js'

const logger = createLogger('workflow-task-bridge')

let initialized = false

function normalizeTaskId(input: {
  taskId?: number
  workflowLogId?: number
  sessionId?: number
}): number {
  const directTaskId = Number(input.taskId ?? 0)
  if (directTaskId > 0) return directTaskId

  const logId = Number(input.workflowLogId ?? 0)
  if (logId > 0) {
    const log = getClawWorkflowStore().workflowLog.get(logId)
    if (log?.task_id && log.task_id > 0) return log.task_id
    if (log?.session_id && log.session_id > 0) {
      const sessionData = clawDb.getSessionData(log.session_id)
      const sessionTaskId = Number(sessionData.taskId ?? 0)
      if (sessionTaskId > 0) return sessionTaskId
    }
  }

  const sessionId = Number(input.sessionId ?? 0)
  if (sessionId > 0) {
    const sessionData = clawDb.getSessionData(sessionId)
    const sessionTaskId = Number(sessionData.taskId ?? 0)
    if (sessionTaskId > 0) return sessionTaskId
  }

  return 0
}

function emitTaskUpdated(
  taskId: number,
  payload: { status?: string; processing?: string }
): void {
  void eventBus.emit('claw:task:updated', { taskId, ...payload })
}

function updateTaskStatus(input: {
  taskId: number
  status: string
  remark?: string | null
  result?: string | null
  end?: boolean
  start?: boolean
}): void {
  const task = clawDb.findTaskById(input.taskId)
  if (!task) return
  if (
    ['success', 'completed', 'failed', 'canceled'].includes(task.status) &&
    task.status === input.status
  ) {
    return
  }

  clawDb.updateTaskStatus(
    input.taskId,
    input.status as import('../storage/store/types.js').ClawTaskStatus,
    input.remark ?? null
  )
  const patch: Parameters<typeof clawDb.updateTask>[1] = {}
  if (input.result !== undefined) patch.result = input.result
  if (input.status !== 'running') patch.processing = null
  if (input.start) patch.startAt = task.start_at ?? new Date().toISOString()
  if (input.end) patch.endAt = new Date().toISOString()
  if (Object.keys(patch).length > 0) clawDb.updateTask(input.taskId, patch)
  emitTaskUpdated(input.taskId, { status: input.status })
}

function markFromWorkflow(input: {
  workflowLogId?: number
  workflowName: string
  sessionId?: number
  taskId?: number
  status?: string
  statusMsg?: string
}): void {
  const taskId = normalizeTaskId(input)
  if (!taskId || !input.status) return
  if (input.status === 'running') {
    updateTaskStatus({ taskId, status: 'running', start: true })
    return
  }
  if (input.status === 'paused') {
    updateTaskStatus({
      taskId,
      status: 'asking',
      remark: input.statusMsg || 'workflow',
    })
    return
  }
  if (input.status === 'cancelled') {
    updateTaskStatus({
      taskId,
      status: 'canceled',
      remark: input.statusMsg || 'workflow cancelled',
      result: input.statusMsg || null,
      end: true,
    })
    return
  }
  if (input.status === 'failed') {
    updateTaskStatus({
      taskId,
      status: 'failed',
      remark: input.statusMsg || 'workflow failed',
      result: input.statusMsg || 'workflow failed',
      end: true,
    })
    return
  }
  if (input.status === 'success') {
    updateTaskStatus({
      taskId,
      status: 'completed',
      remark: null,
      result: input.statusMsg ?? undefined,
      end: true,
    })
  }
}

export function initWorkflowTaskStatusBridge(): void {
  if (initialized) return
  initialized = true

  eventBus.on('claw:workflow:statusChanged', (evt) => {
    try {
      markFromWorkflow(evt)
    } catch (err) {
      logger.warn({ err }, 'workflow status task sync failed')
    }
  })

  eventBus.on('claw:workflow:end', (evt) => {
    try {
      markFromWorkflow(evt)
    } catch (err) {
      logger.warn({ err }, 'workflow end task sync failed')
    }
  })

  logger.info('Workflow task status bridge initialized')
}
