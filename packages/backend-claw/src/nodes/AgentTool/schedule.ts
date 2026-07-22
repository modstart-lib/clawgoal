import { AIMessage } from '@langchain/core/messages'
import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowSchedule,
} from '../../../../backend/src/workflow/type.js'
import { eventBus } from '../../event/eventBus.js'
import { clawDb } from '../../storage/store/index.js'
import { formatToolResultForModel } from '../../../../backend/src/agent/tools/index.js'
import type { WorkflowSharedContext } from '../types.js'

function storeRawAgentToolMessage(
  tenantId: number,
  userId: number,
  sessionId: number,
  msg: AIMessage
): void {
  try {
    clawDb.insertAgentMessageRaw({
      tenantId,
      userId,
      sessionId,
      message: JSON.stringify({ type: msg._getType(), content: msg.content }),
    })
  } catch {
    // non-blocking
  }
}

/**
 * AgentTool node — executes a registered tool directly without an LLM.
 *
 * Reads/writes via sharedContext.state:
 *   - state.lastOutput / state.context  (input hints + result storage)
 *   - state.messages                    (ToolMessage appended)
 *
 * node.properties.data fields:
 *   - toolName: string
 *   - input?: Record<string, any>   (static overrides, merged with state hints)
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    _ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const shared = param.sharedContext as WorkflowSharedContext
    const { agent, agentContext, chatId, channelId } = shared
    const state = shared.state

    const data = param.node.properties.data || {}
    const toolName: string | undefined = data.toolName
    if (!toolName) {
      return {
        status: 'error',
        statusMsg: 'AgentTool: toolName is required',
        runOutputs: {},
      }
    }

    const args: Record<string, unknown> = {
      ...(state.context ?? {}),
      ...(data.input ?? {}),
    }
    if (typeof state.lastOutput === 'string' && state.lastOutput.trim()) {
      if (typeof args.search !== 'string') args.search = state.lastOutput
      if (typeof args.keywords !== 'string') args.keywords = state.lastOutput
      // For web_batch_search: auto-populate keywordsList from lastOutput if missing
      if (!Array.isArray(args.keywordsList))
        args.keywordsList = [state.lastOutput]
      // For web_batch_fetch: auto-populate urlList from lastOutput if missing
      if (!Array.isArray(args.urlList))
        args.urlList = state.lastOutput
          .split(/\s+/)
          .filter((s) => s.startsWith('http'))
    }

    const { toolRegistry } = await import('../../tools/index.js')
    const allowedTools = toolRegistry.getEffectiveAllowedTools(
      agent.config.capabilities.tools,
      agent.config.permissions
    )
    const allowedMcps = agent.config.capabilities.mcps ?? []
    const toolCallId = `${param.node.id}_direct`

    eventBus.emit('claw:tool:start', {
      agentId: agent.id,
      chatId,
      sessionId: agentContext.sessionId,
      toolName,
      toolCallId,
      params: args,
      channelId,
    })

    const ts = Date.now()
    const toolResult = await toolRegistry.execute(
      toolName,
      args,
      allowedTools,
      {
        agentContext,
        toolCallId,
        abortSignal: shared.abortSignal,
      },
      allowedMcps
    )
    const durationMs = Date.now() - ts
    const output = formatToolResultForModel(toolName, toolResult)

    eventBus.emit('claw:tool:end', {
      agentId: agent.id,
      chatId,
      sessionId: agentContext.sessionId,
      toolName,
      toolCallId,
      success: toolResult.success,
      durationMs,
      result: output,
      channelId,
    })

    state.lastOutput = output
    state.context[toolName] = output
    const msg = new AIMessage(
      `Tool ${toolName} result:\n${output || '(empty result)'}`
    )
    state.messages.push(msg)
    storeRawAgentToolMessage(
      agent.tenantId,
      agent.userId,
      agentContext.sessionId ?? 0,
      msg
    )

    return {
      status: 'success',
      statusMsg: '',
      runOutputs: { Output: output },
      runData: { _meta: { tools: [toolName] } },
    }
  },
} satisfies WorkflowSchedule
