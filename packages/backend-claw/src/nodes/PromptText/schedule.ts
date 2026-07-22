/**
 * PromptText node — outputs static prompt text from node data.
 *
 * This node simply reads the `promptText` field from node properties data
 * and returns it as the node output. No LLM call or tool execution is needed.
 * The output is stored in `state.lastOutput` and `runOutputs.Text`.
 */

import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowSchedule,
} from '../../../../backend/src/workflow/type.js'
import type { WorkflowSharedContext } from '../types.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    _ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const shared = param.sharedContext as WorkflowSharedContext
    const state = shared.state
    const data = param.node.properties.data || {}
    const promptText: string = data.promptText ?? ''

    state.lastOutput = promptText

    return {
      status: 'success',
      statusMsg: '',
      runOutputs: { Text: promptText },
    }
  },
} satisfies WorkflowSchedule
