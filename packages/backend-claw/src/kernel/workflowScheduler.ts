/**
 * Workflow Scheduler — periodically checks all user workflows with
 * scheduled trigger mode and runs them when their cron expression matches.
 *
 * Uses the same per-minute tick pattern as the backup scheduler
 * (packages/backend/src/utils/backup.ts).
 */
import { matchesCron } from '../../../backend/src/utils/cron.js'
import { config } from '../../../backend/src/config/index.js'
import { createLogger } from './logger.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import type { WorkflowData } from '../../../backend/src/workflow/type.js'
import type { TriggerConfig } from '../../../backend/src/workflow/type.js'

const logger = createLogger('workflow-scheduler')

let intervalId: ReturnType<typeof setInterval> | null = null

/**
 * Start the per-minute workflow scheduler.
 */
export function startWorkflowScheduler(): void {
  if (intervalId) {
    logger.warn('Workflow scheduler already started — ignoring duplicate init')
    return
  }

  logger.info('Workflow scheduler started')
  tick()
  intervalId = setInterval(tick, 60_000)
}

/**
 * Stop the workflow scheduler (for graceful shutdown / tests).
 */
export function stopWorkflowScheduler(): void {
  if (intervalId) {
    clearInterval(intervalId)
    intervalId = null
    logger.info('Workflow scheduler stopped')
  }
}

function tick(): void {
  try {
    const store = getClawWorkflowStore()
    const workflows = store.workflow.listAllEnabled()

    const now = new Date()
    // Apply timezone offset so the cron expression is evaluated in local time
    const offset = config.timezone ?? 0
    now.setUTCHours(now.getUTCHours() + offset)

    for (const workflow of workflows) {
      const triggerConfig = getStartNodeTriggerConfig(workflow.data)
      if (!triggerConfig || triggerConfig.mode !== 'scheduled') continue
      if (!triggerConfig.cronExpression) continue

      if (!matchesCron(triggerConfig.cronExpression, now)) continue

      logger.info(
        {
          workflowId: workflow.id,
          workflowName: workflow.name,
          cron: triggerConfig.cronExpression,
        },
        'Cron matched — running scheduled workflow'
      )

      // Run the workflow asynchronously (fire-and-forget)
      runScheduledWorkflow(workflow).catch((err) => {
        logger.error(
          { workflowId: workflow.id, workflowName: workflow.name, err },
          'Scheduled workflow execution failed'
        )
      })
    }
  } catch (err) {
    logger.error({ err }, 'Workflow scheduler tick error')
  }
}

function getStartNodeTriggerConfig(data: unknown): TriggerConfig | undefined {
  if (!data || typeof data !== 'object') return undefined
  const wfData = data as WorkflowData
  const nodes = Array.isArray(wfData.nodes) ? wfData.nodes : []
  const startNode = nodes.find((n) => n.type === 'Start')
  if (!startNode) return undefined
  return startNode.properties?.data?.triggerConfig as TriggerConfig | undefined
}

async function runScheduledWorkflow(workflow: {
  id?: number
  name: string
  tenant_id: number
  user_id: number
}): Promise<void> {
  const { runClawWorkflow } = await import('./clawWorkflowService.js')
  await runClawWorkflow({
    tenantId: workflow.tenant_id,
    userId: workflow.user_id,
    id: workflow.id,
    workflowName: workflow.name,
    outputSource: 'web',
  })
}
