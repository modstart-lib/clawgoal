import {
  ensureAgentBuiltinWorkflowSettings,
  listClawWorkflows,
  runClawWorkflow,
} from '../kernel/clawWorkflowService.js'
import { extractUserWorkflowInputSchema } from '../kernel/workflowInputSchema.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import type { ToolContext, ToolDefinition, ToolResult } from '../types/index.js'

export const workflowListDefinition: ToolDefinition = {
  name: 'workflow_list',
  description:
    'List workflows this agent can call. Shows only inputs the model must provide; preset inputs are hidden and merged automatically.',
  parameters: {
    type: 'object',
    properties: {},
  },
}

export async function workflowList(
  _args: Record<string, never>,
  context: ToolContext
): Promise<ToolResult> {
  ensureAgentBuiltinWorkflowSettings({
    tenantId: context.agentContext.tenantId,
    userId: context.agentContext.userId,
    agentId: context.agentContext.agentId,
  })
  const settingMap = new Map(
    getClawWorkflowStore()
      .agentWorkflowSetting.list(
        context.agentContext.tenantId,
        context.agentContext.userId,
        context.agentContext.agentId
      )
      .map((row) => [row.workflow_name, row])
  )
  const records = listClawWorkflows({
    tenantId: context.agentContext.tenantId,
    userId: context.agentContext.userId,
    agentId: context.agentContext.agentId,
    callableOnly: true,
  })
    .filter((item) => {
      const setting = settingMap.get(item.name)
      return setting ? Boolean(setting.enable) : false
    })
    .map((item) => {
      const setting = settingMap.get(item.name)
      const agentFill = new Set(setting?.agentFillInputs ?? [])
      const inputSchema = extractUserWorkflowInputSchema(item.data)
      const agentInputSchema = inputSchema.filter((field) =>
        agentFill.has(field.name)
      )
      return {
        name: item.name,
        title: item.title,
        description: item.description,
        inputSchema: agentInputSchema,
        agentFillInputs: [...agentFill],
      }
    })

  // Format output as readable text so the LLM can directly relay it to the user,
  // instead of raw JSON which some models struggle to parse.
  const lines: string[] = []
  if (records.length === 0) {
    lines.push('This agent has no callable workflows enabled.')
  } else {
    lines.push(`This agent has ${records.length} callable workflow(s):`)
    for (const r of records) {
      lines.push(
        `- ${r.name} (${r.title}): ${r.description || 'No description'}`
      )
      if (r.inputSchema.length > 0) {
        lines.push(
          `  Inputs to provide in workflow_execute.inputs: ${r.inputSchema
            .map(
              (field) =>
                `${field.name}${field.title ? ` (${field.title})` : ''}`
            )
            .join(', ')}`
        )
      } else {
        lines.push('  No inputs are required.')
      }
    }
    lines.push('')
    lines.push(
      'Use workflow_execute with the workflow name to run one. Only include the inputs listed above.'
    )
  }
  const textOutput = lines.join('\n')

  return {
    success: true,
    output: textOutput,
    meta: { records },
  }
}

export const workflowExecuteDefinition: ToolDefinition = {
  name: 'workflow_execute',
  description:
    'Execute a callable workflow by name. Only use names returned by workflow_list. Only pass inputs listed by workflow_list; hidden preset inputs are merged automatically.',
  parameters: {
    type: 'object',
    properties: {
      workflow_name: {
        type: 'string',
        description: 'Workflow name, for example programer.coder.',
      },
      inputs: {
        type: 'object',
        description:
          'Only the workflow inputs listed by workflow_list. Omit this object when workflow_list says no inputs are required.',
        properties: {},
      },
    },
    required: ['workflow_name'],
  },
}

export async function workflowExecute(
  args: { workflow_name?: string; inputs?: Record<string, unknown> },
  context: ToolContext
): Promise<ToolResult> {
  const workflowName = args.workflow_name?.trim()
  if (!workflowName) {
    return { success: false, output: '', error: 'workflow_name is required' }
  }

  try {
    const agentContext = context.agentContext
    const source = agentContext.source ?? ''
    const channelId =
      typeof agentContext.channelId === 'number'
        ? agentContext.channelId
        : undefined
    const chatId =
      typeof agentContext.chatId === 'number' ? agentContext.chatId : undefined
    const result = await runClawWorkflow({
      tenantId: agentContext.tenantId,
      userId: agentContext.userId,
      agentId: agentContext.agentId,
      sessionId: agentContext.sessionId,
      taskId: agentContext.taskId,
      chatId,
      outputSource: channelId === 0 && source !== 'channel' ? 'web' : 'channel',
      workflowName,
      inputs: args.inputs ?? {},
    })
    return {
      success: true,
      output: JSON.stringify({
        logId: result.logId,
        status: result.status,
        summary: result.summary,
        outputs: {},
        files: [],
      }),
      ...(result.status === 'paused'
        ? { control: { type: 'pause' as const, reason: 'asks' as const } }
        : {}),
      meta: result,
    }
  } catch (err) {
    return {
      success: false,
      output: '',
      error: String((err as Error).message),
    }
  }
}
