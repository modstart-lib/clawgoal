/**
 * runtime.ts — Read/write programer workflow runtime state.
 *
 * Runtime is stored in:
 *   1. setContext('_runtime') — in-memory, for fast access during execution
 *   2. claw_workflow_log.data.state.runtime — persistent, survives pause/resume
 *
 * On workflow resume, runtime is loaded from claw_workflow_log back into setContext.
 */
import { getClawWorkflowStore } from '../../../storage/workflowStore.js'
import { safeJsonParse } from '../../../../../backend/src/utils/json.js'
import type { ClawgoalAPI } from '../../../kernel/dynamicCode.js'

export type ProgramerPhase = 'coder' | 'done' | 'failed'

export interface ProgramerRuntime {
  phase?: ProgramerPhase
  workdir?: string
  workspaceHostId?: number
  aiExecutor?: string
  model?: string
  taskText?: string
}

const RUNTIME_KEY = '_runtime'

function getWorkflowLogId(clawgoal: ClawgoalAPI): number | undefined {
  const ctx = clawgoal.agentContext as unknown as Record<string, unknown>
  return ctx.workflowLogId as number | undefined
}

function persist(clawgoal: ClawgoalAPI, data: ProgramerRuntime): void {
  const logId = getWorkflowLogId(clawgoal)
  if (!logId) return
  try {
    const store = getClawWorkflowStore()
    const log = store.workflowLog.get(logId)
    if (!log) return
    const parsed = safeJsonParse(
      log.data,
      {} as Record<string, any>,
      'runtime.persist'
    )
    if (!parsed.state) parsed.state = {}
    parsed.state.runtime = data
    store.workflowLog.updateData(logId, JSON.stringify(parsed))
  } catch {
    // non-blocking
  }
}

function load(clawgoal: ClawgoalAPI): ProgramerRuntime | undefined {
  const logId = getWorkflowLogId(clawgoal)
  if (!logId) return undefined
  try {
    const store = getClawWorkflowStore()
    const log = store.workflowLog.get(logId)
    if (!log) return undefined
    const parsed = safeJsonParse(
      log.data,
      {} as Record<string, any>,
      'runtime.load'
    )
    return (parsed.state?.runtime ?? {}) as ProgramerRuntime
  } catch {
    return undefined
  }
}

/**
 * Load runtime directly from a given workflow log (by logId).
 * Used when a new execution continues from a paused log (clone-on-resume).
 */
export function loadRuntimeFromLog(logId: number): ProgramerRuntime {
  try {
    const store = getClawWorkflowStore()
    const log = store.workflowLog.get(logId)
    if (!log) return {}
    const parsed = safeJsonParse(
      log.data,
      {} as Record<string, any>,
      'runtime.loadFromLog'
    )
    return (parsed.state?.runtime ?? {}) as ProgramerRuntime
  } catch {
    return {}
  }
}

/**
 * Read runtime: memory first, fall back to claw_workflow_log.
 */
export function getRuntime(clawgoal: ClawgoalAPI): ProgramerRuntime {
  const mem = clawgoal.getContext(RUNTIME_KEY) as ProgramerRuntime | undefined
  if (mem && Object.keys(mem).length > 0) return mem
  // First access: load from persistent store
  const stored = load(clawgoal)
  if (stored) {
    clawgoal.setContext(RUNTIME_KEY, stored)
  }
  return stored ?? {}
}

/**
 * Write runtime: both in-memory and persistent.
 */
export function setRuntime(
  clawgoal: ClawgoalAPI,
  updates: Partial<ProgramerRuntime>
): void {
  const current = getRuntime(clawgoal)
  const next = { ...current, ...updates }
  clawgoal.setContext(RUNTIME_KEY, next)
  persist(clawgoal, next)
}
