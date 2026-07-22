import type { AgentExecutor } from '../agentExecutor.js'
import { asksDefinition, asksTool } from './asks.js'
import { readFileDefinition, readFileTool } from './readFile.js'
import { searchFileDefinition, searchFileTool } from './searchFile.js'
import { writeFileDefinition, writeFileTool } from './writeFile.js'
export type { AgentContext, ToolContext } from '../../model/types.js'
import type { AgentContext, ToolContext } from '../../model/types.js'

// ─── Shared tool protocol ────────────────────────────────────────────────────

/** JSON Schema for a single tool parameter property (supports primitives, arrays and nested objects) */
export interface ToolParameterProperty {
  type: string
  description: string
  enum?: string[]
  /** For type: 'array' — describes the array element schema */
  items?:
    | ToolParameterProperty
    | {
        type: string
        description?: string
        properties?: Record<string, ToolParameterProperty>
        required?: string[]
      }
  /** For type: 'object' — nested object schema */
  properties?: Record<string, ToolParameterProperty>
  required?: string[]
}

/** JSON Schema for tool parameter definitions */
export interface ToolParameterSchema {
  type: 'object'
  properties: Record<string, ToolParameterProperty>
  required?: string[]
}

/** Per-action metadata enabling fine-grained `tool.action` permission control */
export interface ToolActionDef {
  /** One-sentence description of what this action does */
  summary: string
  /**
   * Names of action-specific parameters to expose for this action.
   * - For tools with a nested `params` object: keys within `params.properties`.
   * - For flat-param tools (e.g. file): keys within top-level `parameters.properties`.
   * When omitted, parameter-level filtering is skipped for this action.
   */
  params?: string[]
}

/** A registered tool that can be called by the Model */
export interface ToolDefinition {
  name: string
  description: string
  parameters: ToolParameterSchema
}

export type ToolControl = {
  type: 'pause'
  reason: 'asks'
}

/** Result from executing a tool */
export interface ToolResult {
  success: boolean
  output: string
  error?: string
  /** Structured metadata for programmatic consumption by code nodes */
  meta?: Record<string, any>
  /** Optional control signal for the caller; not part of the model-visible data payload. */
  control?: ToolControl
}

export type AgentToolContext = ToolContext & {
  executor: AgentExecutor
}

export type AgentToolHandler = (
  args: Record<string, any>,
  context: AgentToolContext
) => Promise<ToolResult>

export type RegisteredAgentTool = ToolDefinition & {
  func: AgentToolHandler
}

export type ModelToolResultPayload = {
  success: boolean
  tool: string
  output: string
  message: string
  isEmpty: boolean
  error?: string
  meta?: Record<string, any>
  control?: ToolControl
}

export function buildModelToolResultPayload(
  toolName: string,
  toolResult: ToolResult
): ModelToolResultPayload {
  const output = toolResult.success ? toolResult.output : ''
  const trimmedOutput = output.trim()
  const error = toolResult.success ? undefined : toolResult.error || output
  const metaMessage =
    toolResult.meta && typeof toolResult.meta.message === 'string'
      ? toolResult.meta.message
      : ''
  const message = toolResult.success
    ? metaMessage ||
      (trimmedOutput ? '工具执行成功。' : '工具执行成功，但没有返回内容。')
    : `工具执行失败：${error || '未知错误'}`

  return {
    success: toolResult.success,
    tool: toolName,
    output,
    message,
    isEmpty: toolResult.success && trimmedOutput.length === 0,
    ...(error ? { error } : {}),
    ...(toolResult.meta ? { meta: toolResult.meta } : {}),
    ...(toolResult.control ? { control: toolResult.control } : {}),
  }
}

export function formatToolResultForModel(
  toolName: string,
  toolResult: ToolResult
): string {
  return JSON.stringify(buildModelToolResultPayload(toolName, toolResult))
}

export const AgentTools = {
  readFile: 'read_file',
  writeFile: 'write_file',
  searchFile: 'search_file',
  asks: 'asks',
} as const

export type AgentToolName = (typeof AgentTools)[keyof typeof AgentTools]

/**
 * Get the specified tool list
 * @param executor Agent executor instance
 * @param toolNames Array of tool names to retrieve, e.g., ['asks', 'read_file', 'write_file']
 * @returns Array of lightweight tool definitions with native handlers.
 * @throws If the tool name is invalid or not implemented
 *
 * @example
 * ```typescript
 * const tools = useTools(context.executor, ['asks', 'read_file']);
 * await modelCallWithTools({ tools, ... });
 * ```
 */
export function useTools(
  executor: AgentExecutor,
  toolNames: AgentToolName[]
): RegisteredAgentTool[] {
  const tools: RegisteredAgentTool[] = []
  const validToolNames = Object.values(AgentTools)

  for (const toolName of toolNames) {
    if (!validToolNames.includes(toolName)) {
      throw new Error(
        `Invalid tool name: "${toolName}". Valid tools are: ${validToolNames.join(', ')}`
      )
    }
    switch (toolName) {
      case AgentTools.asks:
        tools.push(registerTool(asksDefinition, asksTool, executor))
        break
      case AgentTools.readFile:
        tools.push(registerTool(readFileDefinition, readFileTool, executor))
        break
      case AgentTools.searchFile:
        tools.push(registerTool(searchFileDefinition, searchFileTool, executor))
        break
      case AgentTools.writeFile:
        tools.push(registerTool(writeFileDefinition, writeFileTool, executor))
        break
      default:
        throw new Error(`Tool "${toolName}" is not implemented`)
    }
  }

  return tools
}

function registerTool(
  definition: ToolDefinition,
  handler: AgentToolHandler,
  executor: AgentExecutor
): RegisteredAgentTool {
  return {
    ...definition,
    func: async (args, context) => handler(args, { ...context, executor }),
  }
}

/**
 * Manually invoke a single tool (without going through Model)
 * @param executor Agent executor instance
 * @param toolName Tool name
 * @param input Tool input parameters
 * @param onModelToolsStart Callback when tool call starts
 * @param onModelToolsEnd Callback when tool call ends
 * @param toolsGetter Custom tool resolver (defaults to useTools; can pass useMarketTools etc.)
 * @returns Tool execution result string
 *
 * @example
 * ```typescript
 * // Using default agent tools
 * const result = await callTool(executor, 'read_file', { filename: 'content.md' });
 * // Using market extended tools
 * const result = await callTool(executor, 'material_read', { id: 1 }, onStart, onEnd, useMarketTools);
 * ```
 */
export async function callTool(
  executor: AgentExecutor,
  toolName: AgentToolName | string,
  input: Record<string, any> = {},
  /** Callback when tool call starts */
  onModelToolsStart?: (name: string, args: any) => void | Promise<void>,
  /** Callback when tool call ends */
  onModelToolsEnd?: (
    name: string,
    status: 'success' | 'fail',
    result?: string,
    error?: string
  ) => void | Promise<void>,
  /** Custom tool resolver (defaults to useTools; can pass extended native tool registries etc.) */
  toolsGetter?: (executor: AgentExecutor, names: any[]) => RegisteredAgentTool[]
): Promise<string> {
  const getter =
    toolsGetter ??
    ((exec: AgentExecutor, names: string[]) =>
      useTools(exec, names as AgentToolName[]))
  const [tool] = getter(executor, [toolName])
  if (!tool) throw new Error(`Tool "${toolName}" is not implemented`)
  if (onModelToolsStart) await onModelToolsStart(toolName, input)
  try {
    const result = await tool.func(input, {
      executor,
      agentContext: {
        logger: executor.logger,
        tenantId: executor.tenantId,
        userId: executor.userId,
        sessionId: executor.taskId,
        agentId: 0,
        taskId: executor.taskId,
      },
      toolCallId: `${toolName}_${Date.now()}`,
    })
    const resultStr = formatToolResultForModel(toolName, result)
    if (onModelToolsEnd)
      await onModelToolsEnd(
        toolName,
        result.success ? 'success' : 'fail',
        result.success ? resultStr : undefined,
        result.success ? undefined : result.error
      )
    return resultStr
  } catch (error: any) {
    if (onModelToolsEnd)
      await onModelToolsEnd(toolName, 'fail', undefined, error.message)
    throw error
  }
}
