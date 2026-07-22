import type { BaseMessage } from '@langchain/core/messages'
import type {
  Agent,
  AgentContext,
  ModelRef,
  ModelSlots,
} from '../types/index.js'

/**
 * Mutable state shared across all nodes during a single workflow execution.
 * Passed via WorkflowExecuteContext.sharedContext.
 */
export interface WorkflowState {
  /** Growing message history (OpenAI-compatible). Shared across all nodes. */
  messages: BaseMessage[]
  /** Text output of the most recently executed node (used by routing). */
  lastOutput: string
  /** Structured control state used to pause or abort the workflow without sentinel strings. */
  control?: { type: 'paused'; reason: 'asks' } | { type: 'aborted' }
  /** Free-form key/value scratchpad for inter-node data passing. */
  context: Record<string, unknown>
  /** Number of messages already persisted to DB; nodes only persist messages[storedMessageCount:] */
  storedMessageCount: number
}

/** The full shared context object injected into every Agent node. */
export interface WorkflowSharedContext {
  state: WorkflowState
  agent: Agent
  agentContext: AgentContext
  chatId: number
  channelId?: number
  /** Workflow DB row ID (set after wfRow is created). */
  workflowId?: number
  workflowName?: string
  workflowModels?: ModelSlots
  modelOverrides?: Record<string, Partial<ModelRef>>
  /**
   * Cancel the running workflow execution.
   * Set by _runGraph() immediately after startExecution() is called.
   * Nodes can call this to stop the workflow early (e.g. on ASKS pause).
   */
  cancelWorkflow?: () => void
  /** Signal raised when the current agent turn is cancelled. */
  abortSignal?: AbortSignal
  /**
   * Progress callback threaded from _runGraph() so individual nodes
   * (e.g. AgentModel) can emit fine-grained events (model_call_end, etc.).
   */
  progressCallback?: (event: Record<string, unknown>) => void
}
