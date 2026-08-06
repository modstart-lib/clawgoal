/**
 * Intent Detector — determines the next routing action for incoming messages
 * based on the current session's workflow state and the user's message.
 *
 * Returns an IntentAction that the gateway uses to decide how to handle the message.
 */

import type { Agent } from '../types/index.js'
import type { AgentContext } from '../../../backend/src/model/types.js'
import { createLogger } from './logger.js'
import type { SessionWorkflowData } from './sessionWorkflow.js'
import { routeWorkflowIntent } from './platformRouter.js'
import { listWorkflowCatalog } from './workflowCatalog.js'

const logger = createLogger('intent-detector')

// ─── Types ────────────────────────────────────────────────────────────────────

export type IntentAction =
  | 'chat'
  | { type: 'start_workflow'; workflowName: string }
  | { type: 'continue_workflow' }
  | { type: 'terminate_workflow' }
  | { type: 'restore_previous_workflow' }

// ─── Main function ────────────────────────────────────────────────────────────

/**
 * Detect the user's intent and return the next routing action.
 *
 * @param agent         The current agent
 * @param agentContext  Current agent execution context
 * @param userMessage   The raw user message text
 * @param wfState       Current session workflow state
 */
export async function detectIntent(
  agent: Agent,
  agentContext: AgentContext,
  userMessage: string,
  wfState: SessionWorkflowData
): Promise<IntentAction> {
  const callableWorkflowKeys = new Set(
    listWorkflowCatalog({ agentId: agent.id, callableOnly: true })
      .filter((item) => item.roleName === agent.roleName)
      .map((item) => item.roleWorkflowKey)
      .filter((item): item is string => !!item)
  )
  const workflowEntries = Object.entries(agent.config.agents ?? {}).filter(
    ([key]) => callableWorkflowKeys.size === 0 || callableWorkflowKeys.has(key)
  )

  // ── Case 1: workflow is paused — check if user wants to terminate or restore ──
  if (wfState.mode === 'paused') {
    if (wfState.stack && wfState.stack.length > 0) {
      if (_isRestorePreviousIntent(userMessage)) {
        return { type: 'restore_previous_workflow' }
      }
    }

    // Check for terminate intent using LLM (fast, low-token check)
    const shouldTerminate = await _detectTerminateIntent(
      agent,
      agentContext,
      userMessage
    )
    if (shouldTerminate) {
      return { type: 'terminate_workflow' }
    }

    // Default: continue the paused workflow
    return { type: 'continue_workflow' }
  }

  // ── Case 2: workflow is active — same logic as paused ──
  if (wfState.mode === 'active') {
    if (
      wfState.stack &&
      wfState.stack.length > 0 &&
      _isRestorePreviousIntent(userMessage)
    ) {
      return { type: 'restore_previous_workflow' }
    }
    const shouldTerminate = await _detectTerminateIntent(
      agent,
      agentContext,
      userMessage
    )
    if (shouldTerminate) {
      return { type: 'terminate_workflow' }
    }
    return { type: 'continue_workflow' }
  }

  // ── Case 3: idle — check if user wants to start a workflow ──
  if (workflowEntries.length === 0) {
    return 'chat'
  }

  const mentionedWorkflow = workflowEntries.find(
    ([name]) => userMessage === name
  )
  if (mentionedWorkflow) {
    return { type: 'start_workflow', workflowName: mentionedWorkflow[0] }
  }

  if (workflowEntries.length === 1) {
    const workflowName = workflowEntries[0]![0]
    const isTaskRequest = await _detectWorkflowIntent(
      agent,
      agentContext,
      userMessage,
      workflowEntries
    )
    return isTaskRequest === workflowName
      ? { type: 'start_workflow', workflowName }
      : 'chat'
  }

  if (workflowEntries.length === 0) {
    return 'chat'
  }

  const key = await _detectWorkflowIntent(
    agent,
    agentContext,
    userMessage,
    workflowEntries
  )
  if (key === 'chat') return 'chat'
  return { type: 'start_workflow', workflowName: key }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/**
 * Exact command detection for "restore previous workflow" intent.
 */
function _isRestorePreviousIntent(text: string): boolean {
  const normalized = text.trim()
  return new Set([
    '回到上一个任务',
    '回到上个任务',
    '恢复上一个',
    '恢复上一个任务',
    '继续上一个任务',
    '之前的任务',
  ]).has(normalized)
}

/**
 * LLM-based terminate intent detection (16 tokens, temperature 0).
 * Returns true if the user clearly wants to stop/cancel the current workflow.
 */
async function _detectTerminateIntent(
  _agent: Agent,
  _agentContext: AgentContext,
  userMessage: string
): Promise<boolean> {
  return _isTerminateCommand(userMessage)
}

/** Exact-command fallback for terminate intent */
function _isTerminateCommand(text: string): boolean {
  const normalized = text.trim().toLowerCase()
  return new Set([
    '/stop',
    '/cancel',
    '取消',
    '停止',
    '退出',
    '放弃',
    '算了',
    '不要了',
    '换个任务',
    '不做了',
    'cancel',
    'stop',
    'quit',
    'abort',
  ]).has(normalized)
}

/**
 * LLM-based workflow selection (same as AgentWorkflowRunner._runIntentRouter).
 * Returns a workflow name or 'chat'.
 */
async function _detectWorkflowIntent(
  agent: Agent,
  agentContext: AgentContext,
  userMessage: string,
  workflowEntries: [string, { description?: string }][]
): Promise<string> {
  const workflowNames = workflowEntries.map(([k]) => k)

  try {
    const key = await routeWorkflowIntent({
      agent,
      bizId: String(agentContext.sessionId),
      userMessage,
      workflows: workflowEntries.map(([name, item]) => ({
        name,
        description: item.description,
      })),
    })
    return workflowNames.includes(key) ? key : 'chat'
  } catch (err) {
    logger.warn({ err }, 'workflow intent detection failed')
    return 'chat'
  }
}
