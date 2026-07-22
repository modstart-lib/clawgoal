import { generateId } from '../../utils/utils.js'
import { agentEventBus } from '../agentEventBus'
import { EventItemType } from '../types.js'
import type { AgentToolContext, ToolDefinition, ToolResult } from './index.js'

export const asksDefinition: ToolDefinition = {
  name: 'asks',
  description:
    'Use when you need the user to provide additional information, confirm something, or make a choice. Sends an inquiry request to the user and waits for their response.',
  parameters: {
    type: 'object',
    properties: {
      reasoning: {
        type: 'string',
        description:
          'Reason for this action: explain why user input is needed and how the answer will affect subsequent operations',
      },
      content: {
        type: 'string',
        description:
          'Message content (optional) — main content shown to the user',
      },
      question: {
        type: 'string',
        description:
          'Specific question text (optional) — typically shown above the options list',
      },
      options: {
        type: 'array',
        description:
          'Option list (optional), e.g. ["Option A", "Option B", "Option C"]',
        items: {
          type: 'string',
          description: 'Option label',
        },
      },
    },
    required: ['reasoning'],
  },
}

export async function asksTool(
  args: {
    reasoning?: string
    content?: string
    question?: string
    options?: string[]
  },
  context: AgentToolContext
): Promise<ToolResult> {
  const { reasoning, content, question, options } = args
  const { executor } = context
  try {
    executor.logger.info(
      {
        reasoning,
        hasContent: !!content,
        hasQuestion: !!question,
        optionsCount: options?.length,
      },
      '[tool:asks] Sending ask request'
    )
    agentEventBus.emit({
      id: generateId(),
      taskId: executor.taskId,
      event: EventItemType.TaskNodeAsksRequest,
      data: {
        content,
        question,
        options,
      },
      timestamp: Date.now(),
    })
    executor.logger.info('[tool:asks] Ask request sent')
    return {
      success: true,
      output: JSON.stringify({
        sent: true,
        hasContent: !!content,
        hasQuestion: !!question,
        hasOptions: !!options,
        optionsCount: options?.length || 0,
      }),
      meta: {
        message: 'Ask request sent, waiting for user response',
        hasContent: !!content,
        hasQuestion: !!question,
        hasOptions: !!options,
        optionsCount: options?.length || 0,
      },
      control: { type: 'pause', reason: 'asks' },
    }
  } catch (error: any) {
    executor.logger.error(
      { error: error.message },
      '[tool:asks] Ask request failed'
    )
    return {
      success: false,
      output: '',
      error: error.message,
    }
  }
}
