/**
 * Tool registry: central registry for all available tools.
 * Handles tool registration, permission checking, and execution dispatch.
 */

import { createLogger } from '../kernel/logger.js'
import { mcpManager } from '../mcp/manager.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import type {
  Permissions,
  ToolContext,
  ToolDefinition,
  ToolResult,
} from '../types/index.js'
import { clawDb } from '../storage/store/index.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'

import { asksDefinition, asksTool } from './asks.js'
import { contextSetDefinition, contextSet } from './context.js'
import {
  agentListDefinition,
  agentList,
  agentCallDefinition,
  agentCall,
} from './agent.js'
import {
  fileReadDefinition,
  fileRead,
  fileWriteDefinition,
  fileWrite,
  grepDefinition,
  grepTool,
} from './file.js'
import { shellExecDefinition, shellExec } from './shell.js'
import { pythonExecDefinition, pythonExec } from './python.js'
import {
  webBatchSearchDefinition,
  webBatchSearch,
  webBatchFetchDefinition,
  webBatchFetch,
} from './web.js'
import { skillsSearchDefinition, skillsSearchTool } from './skills.js'
import {
  memoryGetDefinition,
  memoryGet,
  memoryUpdateDefinition,
  memoryUpdate,
  memoryGlobalGetDefinition,
  memoryGlobalGet,
  memoryGlobalUpdateDefinition,
  memoryGlobalUpdate,
  userGetDefinition,
  userGet,
  userUpdateDefinition,
  userUpdate,
  soulGetDefinition,
  soulGet,
  soulUpdateDefinition,
  soulUpdate,
} from './memory.js'
import {
  cronListDefinition,
  cronList,
  cronGetDefinition,
  cronGet,
  cronBatchAddDefinition,
  cronBatchAdd,
  cronBatchDeleteDefinition,
  cronBatchDelete,
  cronTaskUpdateDefinition,
  cronTaskUpdate,
  cronRunDefinition,
  cronRun,
} from './cron.js'
import {
  taskListDefinition,
  taskList,
  taskBatchAddDefinition,
  taskBatchAdd,
  taskBatchEditDefinition,
  taskBatchEdit,
  taskBatchDeleteDefinition,
  taskBatchDelete,
  sharedContentGetDefinition,
  sharedContentGet,
  sharedContentSetDefinition,
  sharedContentSet,
} from './task.js'
import {
  taskJobDispatchDefinition,
  taskJobDispatch,
  taskJobSuccessDefinition,
  taskJobSuccess,
  taskJobFailDefinition,
  taskJobFail,
} from './task_job.js'
import {
  projectListDefinition,
  projectList,
  projectBatchAddDefinition,
  projectBatchAdd,
  projectBatchEditDefinition,
  projectBatchEdit,
  projectBatchDeleteDefinition,
  projectBatchDelete,
} from './project.js'
import {
  eventBatchAddDefinition,
  eventBatchAdd,
  eventBatchEditDefinition,
  eventBatchEdit,
  eventBatchDeleteDefinition,
  eventBatchDelete,
} from './event.js'
import {
  backlogListDefinition,
  backlogList,
  backlogBatchAddDefinition,
  backlogBatchAdd,
  backlogBatchEditDefinition,
  backlogBatchEdit,
  backlogBatchDeleteDefinition,
  backlogBatchDelete,
} from './backlog.js'
import {
  metricListDefinition,
  metricList,
  metricBatchAddDefinition,
  metricBatchAdd,
  metricBatchEditDefinition,
  metricBatchEdit,
  metricBatchDeleteDefinition,
  metricBatchDelete,
  metricItemListDefinition,
  metricItemList,
  metricItemBatchAddDefinition,
  metricItemBatchAdd,
  metricItemBatchDeleteDefinition,
  metricItemBatchDelete,
} from './metric.js'
import {
  noteListDefinition,
  noteList,
  noteGetDefinition,
  noteGet,
  noteSearchDefinition,
  noteSearch,
  noteBatchAddDefinition,
  noteBatchAdd,
  noteBatchEditDefinition,
  noteBatchEdit,
  noteBatchDeleteDefinition,
  noteBatchDelete,
} from './note.js'
import {
  wikiListDefinition,
  wikiList,
  wikiGetDefinition,
  wikiGet,
  wikiSearchDefinition,
  wikiSearch,
  wikiBatchAddDefinition,
  wikiBatchAdd,
  wikiBatchEditDefinition,
  wikiBatchEdit,
  wikiBatchDeleteDefinition,
  wikiBatchDelete,
} from './wiki.js'
import {
  workspaceHostListDefinition,
  workspaceHostList,
  workspaceHostExecuteDefinition,
  workspaceHostExecute,
  workspaceHostSystemInfoDefinition,
  workspaceHostSystemInfo,
  workspaceHostShellDefinition,
  workspaceHostShell,
  workspaceHostFileReadDefinition,
  workspaceHostFileRead,
  workspaceHostFileStatDefinition,
  workspaceHostFileStat,
  workspaceHostDirListDefinition,
  workspaceHostDirList,
  workspaceHostFileWriteDefinition,
  workspaceHostFileWrite,
  workspaceHostGrepDefinition,
  workspaceHostGrep,
} from './workspaceHost.js'
import {
  workflowListDefinition,
  workflowList,
  workflowExecuteDefinition,
  workflowExecute,
} from './workflow.js'

const logger = createLogger('tools')

/**
 * Tools always given to every agent — no manual config needed in role YAML.
 * Do NOT list these in capabilities.tools.
 */
export const AGENT_DEFAULT_TOOLS = [
  'asks',
  'context_set',
  'soul_get',
  'soul_update',
  'memory_get',
  'memory_update',
  'user_get',
  'user_update',
  'cron_list',
  'cron_get',
  'cron_batch_add',
  'cron_batch_delete',
  'cron_batch_update',
  'cron_run',
  'skills_search',
  'workflow_list',
  'workflow_execute',
] as const

type ToolHandler = (
  args: Record<string, any>,
  context: ToolContext
) => Promise<ToolResult>

interface RegisteredTool {
  definition: ToolDefinition
  handler: ToolHandler
}

type ToolLogLevel = 'info' | 'error'

function stringifyToolLogValue(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function formatToolDetailMessage(message: unknown, data?: unknown): string {
  const base = stringifyToolLogValue(message)
  const extra = stringifyToolLogValue(data)
  return [base, extra].filter(Boolean).join(' ')
}

function appendWorkflowNodeDetailLog(input: {
  logId: number
  nodeId: string
  line: string
}): void {
  const store = getClawWorkflowStore()
  const row = store.workflowLog.get(input.logId)
  if (!row) return
  const data = safeJsonParse(row.data, {}, 'toolDetail.workflowLogData') as
    | { nodes?: any[]; edges?: any[] }
    | undefined
  const node = data?.nodes?.find((item: any) => item.id === input.nodeId)
  if (!node) return
  node.properties = node.properties ?? {}
  node.properties.runData = node.properties.runData ?? {}
  const logs = Array.isArray(node.properties.runData.logs)
    ? node.properties.runData.logs
    : []
  node.properties.runData.logs = [...logs, input.line].slice(-200)
  store.workflowLog.updateStatus(
    input.logId,
    row.status,
    row.status_msg,
    JSON.stringify(data),
    { startTime: row.start_time, endTime: row.end_time }
  )
}

function appendToolDetailLog(
  context: ToolContext,
  toolName: string,
  level: ToolLogLevel,
  message: unknown,
  data?: unknown
): void {
  const jsonLine =
    toolName === 'workspace_host_execute'
      ? JSON.stringify(buildWorkspaceHostToolLogLine(level, message, data))
      : ''
  const content = formatToolDetailMessage(message, data)
  if (!content && !jsonLine) return
  const clipped =
    content.length > 2000 ? `${content.slice(0, 2000)}...` : content
  const status = level === 'error' ? 'error' : 'success'
  const line = jsonLine || `[${status}] ${toolName}: ${clipped}`
  try {
    const workflowLogId = Number(context.meta?.workflowLogId ?? 0)
    if (context.meta?.source === 'workflow' && workflowLogId > 0) {
      const store = getClawWorkflowStore()
      store.workflowLog.appendLog(
        workflowLogId,
        jsonLine
          ? `${jsonLine}\n`
          : `[${new Date().toLocaleString('zh-CN', { hour12: false })}] [${level.toUpperCase()}] ${toolName}: ${clipped}\n`
      )
      const workflowNodeId = String(context.meta?.workflowNodeId ?? '')
      if (workflowNodeId) {
        appendWorkflowNodeDetailLog({
          logId: workflowLogId,
          nodeId: workflowNodeId,
          line,
        })
      }
      return
    }

    if (context.toolCallId) {
      clawDb.appendAgentToolLog(context.toolCallId, line)
    }
  } catch (err) {
    context.agentContext.logger.warn(
      { err, toolName },
      'Failed to append tool detail log'
    )
  }
}

function buildWorkspaceHostToolLogLine(
  level: ToolLogLevel,
  message: unknown,
  data?: unknown
): Record<string, unknown> {
  const ts = new Date().toISOString()
  if (
    message &&
    typeof message === 'object' &&
    !Array.isArray(message) &&
    data === undefined
  ) {
    return {
      ts,
      level,
      ...(message as Record<string, unknown>),
    }
  }
  return {
    ts,
    level,
    message,
    ...(data !== undefined ? { data } : {}),
  }
}

function createToolDetailLogger(context: ToolContext, toolName: string) {
  return {
    info: (message: unknown, data?: unknown) =>
      appendToolDetailLog(context, toolName, 'info', message, data),
    error: (message: unknown, data?: unknown) =>
      appendToolDetailLog(context, toolName, 'error', message, data),
  }
}

/** Central tool registry */
export class ToolRegistry {
  private tools = new Map<string, RegisteredTool>()

  constructor() {
    this.registerBuiltins()
  }

  /** Register all builtin tools */
  private registerBuiltins(): void {
    const tools: [ToolDefinition, ToolHandler][] = [
      // Interaction
      [asksDefinition, asksTool as unknown as ToolHandler],
      [contextSetDefinition, contextSet as unknown as ToolHandler],
      // Agent
      [agentListDefinition, agentList as unknown as ToolHandler],
      [agentCallDefinition, agentCall as unknown as ToolHandler],
      // File system
      [fileReadDefinition, fileRead as unknown as ToolHandler],
      [fileWriteDefinition, fileWrite as unknown as ToolHandler],
      [grepDefinition, grepTool as unknown as ToolHandler],
      // Execution
      [shellExecDefinition, shellExec as unknown as ToolHandler],
      [pythonExecDefinition, pythonExec as unknown as ToolHandler],
      // Web
      [webBatchSearchDefinition, webBatchSearch as unknown as ToolHandler],
      [webBatchFetchDefinition, webBatchFetch as unknown as ToolHandler],
      // Skills
      [skillsSearchDefinition, skillsSearchTool as unknown as ToolHandler],
      // Memory
      [memoryGetDefinition, memoryGet as unknown as ToolHandler],
      [memoryUpdateDefinition, memoryUpdate as unknown as ToolHandler],
      [memoryGlobalGetDefinition, memoryGlobalGet as unknown as ToolHandler],
      [
        memoryGlobalUpdateDefinition,
        memoryGlobalUpdate as unknown as ToolHandler,
      ],
      [userGetDefinition, userGet as unknown as ToolHandler],
      [userUpdateDefinition, userUpdate as unknown as ToolHandler],
      [soulGetDefinition, soulGet as unknown as ToolHandler],
      [soulUpdateDefinition, soulUpdate as unknown as ToolHandler],
      // Cron
      [cronListDefinition, cronList as unknown as ToolHandler],
      [cronGetDefinition, cronGet as unknown as ToolHandler],
      [cronBatchAddDefinition, cronBatchAdd as unknown as ToolHandler],
      [cronBatchDeleteDefinition, cronBatchDelete as unknown as ToolHandler],
      [cronTaskUpdateDefinition, cronTaskUpdate as unknown as ToolHandler],
      [cronRunDefinition, cronRun as unknown as ToolHandler],
      // Task
      [taskListDefinition, taskList as unknown as ToolHandler],
      [taskBatchAddDefinition, taskBatchAdd as unknown as ToolHandler],
      [taskBatchEditDefinition, taskBatchEdit as unknown as ToolHandler],
      [taskBatchDeleteDefinition, taskBatchDelete as unknown as ToolHandler],
      [sharedContentGetDefinition, sharedContentGet as unknown as ToolHandler],
      [sharedContentSetDefinition, sharedContentSet as unknown as ToolHandler],
      // Task Job
      [taskJobDispatchDefinition, taskJobDispatch as unknown as ToolHandler],
      [taskJobSuccessDefinition, taskJobSuccess as unknown as ToolHandler],
      [taskJobFailDefinition, taskJobFail as unknown as ToolHandler],
      // Project
      [projectListDefinition, projectList as unknown as ToolHandler],
      [projectBatchAddDefinition, projectBatchAdd as unknown as ToolHandler],
      [projectBatchEditDefinition, projectBatchEdit as unknown as ToolHandler],
      [
        projectBatchDeleteDefinition,
        projectBatchDelete as unknown as ToolHandler,
      ],
      // Event
      [eventBatchAddDefinition, eventBatchAdd as unknown as ToolHandler],
      [eventBatchEditDefinition, eventBatchEdit as unknown as ToolHandler],
      [eventBatchDeleteDefinition, eventBatchDelete as unknown as ToolHandler],
      // Project Backlog
      [backlogListDefinition, backlogList as unknown as ToolHandler],
      [backlogBatchAddDefinition, backlogBatchAdd as unknown as ToolHandler],
      [backlogBatchEditDefinition, backlogBatchEdit as unknown as ToolHandler],
      [
        backlogBatchDeleteDefinition,
        backlogBatchDelete as unknown as ToolHandler,
      ],
      // Project Metric
      [metricListDefinition, metricList as unknown as ToolHandler],
      [metricBatchAddDefinition, metricBatchAdd as unknown as ToolHandler],
      [metricBatchEditDefinition, metricBatchEdit as unknown as ToolHandler],
      [
        metricBatchDeleteDefinition,
        metricBatchDelete as unknown as ToolHandler,
      ],
      [metricItemListDefinition, metricItemList as unknown as ToolHandler],
      [
        metricItemBatchAddDefinition,
        metricItemBatchAdd as unknown as ToolHandler,
      ],
      [
        metricItemBatchDeleteDefinition,
        metricItemBatchDelete as unknown as ToolHandler,
      ],
      // Project Note
      [noteListDefinition, noteList as unknown as ToolHandler],
      [noteGetDefinition, noteGet as unknown as ToolHandler],
      [noteSearchDefinition, noteSearch as unknown as ToolHandler],
      [noteBatchAddDefinition, noteBatchAdd as unknown as ToolHandler],
      [noteBatchEditDefinition, noteBatchEdit as unknown as ToolHandler],
      [noteBatchDeleteDefinition, noteBatchDelete as unknown as ToolHandler],
      // Project Wiki
      [wikiListDefinition, wikiList as unknown as ToolHandler],
      [wikiGetDefinition, wikiGet as unknown as ToolHandler],
      [wikiSearchDefinition, wikiSearch as unknown as ToolHandler],
      [wikiBatchAddDefinition, wikiBatchAdd as unknown as ToolHandler],
      [wikiBatchEditDefinition, wikiBatchEdit as unknown as ToolHandler],
      [wikiBatchDeleteDefinition, wikiBatchDelete as unknown as ToolHandler],
      // WorkspaceHost
      [
        workspaceHostListDefinition,
        workspaceHostList as unknown as ToolHandler,
      ],
      [
        workspaceHostExecuteDefinition,
        workspaceHostExecute as unknown as ToolHandler,
      ],
      [
        workspaceHostSystemInfoDefinition,
        workspaceHostSystemInfo as unknown as ToolHandler,
      ],
      [
        workspaceHostShellDefinition,
        workspaceHostShell as unknown as ToolHandler,
      ],
      [
        workspaceHostFileReadDefinition,
        workspaceHostFileRead as unknown as ToolHandler,
      ],
      [
        workspaceHostFileStatDefinition,
        workspaceHostFileStat as unknown as ToolHandler,
      ],
      [
        workspaceHostDirListDefinition,
        workspaceHostDirList as unknown as ToolHandler,
      ],
      [
        workspaceHostFileWriteDefinition,
        workspaceHostFileWrite as unknown as ToolHandler,
      ],
      [
        workspaceHostGrepDefinition,
        workspaceHostGrep as unknown as ToolHandler,
      ],
      // Workflow
      [workflowListDefinition, workflowList as unknown as ToolHandler],
      [workflowExecuteDefinition, workflowExecute as unknown as ToolHandler],
    ]
    for (const [def, handler] of tools) {
      this.register(def, handler)
    }
    logger.debug(
      `Registered ${this.tools.size} builtin tools: ${Array.from(this.tools.keys()).join(', ')}`
    )
  }

  /** Register a custom tool */
  register(definition: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(definition.name, { definition, handler })
  }

  /** Get OpenAI-compatible tool definitions for a set of allowed tool names */
  getDefinitionsForRole(allowedTools: string[]): ToolDefinition[] {
    const results: ToolDefinition[] = []
    for (const { definition } of this.tools.values()) {
      if (allowedTools.includes(definition.name)) {
        results.push(definition)
      }
    }
    return results
  }

  /**
   * Get tool definitions including MCP tools for the given allowed lists.
   * Used in processMessage to expose both built-in and MCP tools to the model.
   */
  getDefinitionsWithMcp(
    allowedTools: string[],
    allowedMcps: string[]
  ): ToolDefinition[] {
    const builtins = this.getDefinitionsForRole(allowedTools)
    const mcpDefs = mcpManager.getToolsForAgent(allowedMcps).map(
      (t) =>
        ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }) as unknown as ToolDefinition
    )
    return [...builtins, ...mcpDefs]
  }

  /** Check if the tool itself is accessible */
  isAllowed(toolName: string, allowedTools: string[]): boolean {
    return allowedTools.includes(toolName)
  }

  /** Execute a tool by name, checking permissions first */
  async execute(
    toolName: string,

    args: Record<string, any>,
    allowedTools: string[],
    context: ToolContext,
    allowedMcps: string[] = []
  ): Promise<ToolResult> {
    if (context.abortSignal?.aborted) {
      return { success: false, output: '', error: 'Tool execution aborted.' }
    }
    const detailLogger =
      context.logger ?? createToolDetailLogger(context, toolName)

    // Route MCP tool calls (name format: mcp_{serverName}_{toolName})
    if (toolName.startsWith('mcp_')) {
      const withoutPrefix = toolName.slice(4) // strip 'mcp_'
      const sepIdx = withoutPrefix.indexOf('_')
      if (sepIdx !== -1) {
        const mcpServerName = withoutPrefix.slice(0, sepIdx)
        const mcpToolName = withoutPrefix.slice(sepIdx + 1)
        const allowed = allowedMcps.includes(mcpServerName)
        if (!allowed) {
          context.agentContext.logger.warn(
            `MCP tool access denied: ${toolName}`
          )
          detailLogger.error('访问被拒绝')
          return {
            success: false,
            output: '',
            error: `MCP server "${mcpServerName}" is not allowed for this agent.`,
          }
        }
        const startedAt = new Date().toISOString()
        try {
          detailLogger.info('开始执行')
          const output = await mcpManager.callTool(
            mcpServerName,
            mcpToolName,
            args
          )
          const finishedAt = new Date().toISOString()
          if (context.abortSignal?.aborted) {
            this._logToolCall(
              context,
              toolName,
              args,
              { success: false, output: '', error: 'aborted' },
              startedAt,
              finishedAt
            )
            return {
              success: false,
              output: '',
              error: 'Tool execution aborted.',
            }
          }
          const result: ToolResult = { success: true, output }
          detailLogger.info('执行成功')
          this._logToolCall(
            context,
            toolName,
            args,
            result,
            startedAt,
            finishedAt
          )
          return result
        } catch (err) {
          const finishedAt = new Date().toISOString()
          const msg = err instanceof Error ? err.message : String(err)
          const result: ToolResult = { success: false, output: '', error: msg }
          detailLogger.error('执行异常', msg)
          this._logToolCall(
            context,
            toolName,
            args,
            result,
            startedAt,
            finishedAt
          )
          context.agentContext.logger.error(
            `MCP tool exception: ${toolName} — ${msg}`
          )
          return result
        }
      }
    }

    if (!this.isAllowed(toolName, allowedTools)) {
      context.agentContext.logger.warn(`Tool access denied: ${toolName}`)
      detailLogger.error('访问被拒绝')
      return {
        success: false,
        output: '',
        error: `Tool "${toolName}" is not allowed for this member's role.`,
      }
    }

    const tool = this.tools.get(toolName)
    if (!tool) {
      return {
        success: false,
        output: '',
        error: `Tool "${toolName}" not found in registry.`,
      }
    }

    const startedAt = new Date().toISOString()
    context.agentContext.logger.debug({ toolName, args }, 'Executing tool')
    const toolContext: ToolContext = {
      ...context,
      logger: detailLogger,
    }
    try {
      toolContext.logger?.info('开始执行')
      const result = await tool.handler(args, toolContext)
      const finishedAt = new Date().toISOString()
      this._logToolCall(context, toolName, args, result, startedAt, finishedAt)
      if (context.abortSignal?.aborted) {
        return { success: false, output: '', error: 'Tool execution aborted.' }
      }
      if (result.success) {
        context.agentContext.logger.debug(`Tool success: ${toolName}`)
        toolContext.logger?.info('执行成功')
      } else {
        context.agentContext.logger.warn(
          `Tool failed: ${toolName} — ${result.error}`
        )
        toolContext.logger?.error('执行失败', result.error)
      }
      return result
    } catch (err) {
      const finishedAt = new Date().toISOString()
      const msg = err instanceof Error ? err.message : String(err)
      const result: ToolResult = { success: false, output: '', error: msg }
      this._logToolCall(context, toolName, args, result, startedAt, finishedAt)
      toolContext.logger?.error('执行异常', msg)
      context.agentContext.logger.error(`Tool exception: ${toolName} — ${msg}`)
      return result
    }
  }

  /** Execute a trusted workflow-internal builtin tool without role tool exposure checks */
  async executeInternal(
    toolName: string,
    args: Record<string, any>,
    context: ToolContext
  ): Promise<ToolResult> {
    if (context.abortSignal?.aborted) {
      return { success: false, output: '', error: 'Tool execution aborted.' }
    }

    if (toolName.startsWith('mcp_')) {
      return {
        success: false,
        output: '',
        error: `MCP tool "${toolName}" cannot be executed as an internal builtin tool.`,
      }
    }

    const tool = this.tools.get(toolName)
    if (!tool) {
      return {
        success: false,
        output: '',
        error: `Tool "${toolName}" not found in registry.`,
      }
    }

    const startedAt = new Date().toISOString()
    context.agentContext.logger.debug(
      { toolName, args },
      'Executing internal workflow tool'
    )
    const toolContext: ToolContext = {
      ...context,
      logger: context.logger ?? createToolDetailLogger(context, toolName),
    }
    try {
      toolContext.logger?.info('开始执行')
      const result = await tool.handler(args, toolContext)
      const finishedAt = new Date().toISOString()
      this._logToolCall(context, toolName, args, result, startedAt, finishedAt)
      if (context.abortSignal?.aborted) {
        return { success: false, output: '', error: 'Tool execution aborted.' }
      }
      if (result.success) {
        context.agentContext.logger.debug(`Internal tool success: ${toolName}`)
        toolContext.logger?.info('执行成功')
      } else {
        context.agentContext.logger.warn(
          `Internal tool failed: ${toolName} — ${result.error}`
        )
        toolContext.logger?.error('执行失败', result.error)
      }
      return result
    } catch (err) {
      const finishedAt = new Date().toISOString()
      const msg = err instanceof Error ? err.message : String(err)
      const result: ToolResult = { success: false, output: '', error: msg }
      this._logToolCall(context, toolName, args, result, startedAt, finishedAt)
      toolContext.logger?.error('执行异常', msg)
      context.agentContext.logger.error(
        `Internal tool exception: ${toolName} — ${msg}`
      )
      return result
    }
  }

  /** Log a tool call to the database */
  private _logToolCall(
    context: ToolContext,
    toolName: string,
    args: Record<string, unknown>,
    result: ToolResult,
    startedAt: string,
    finishedAt: string
  ): void {
    try {
      const ac = context.agentContext
      const source = String(context.meta?.source ?? '')
      const argsSnippet = JSON.stringify(args).slice(0, 1000)
      const resultSnippet = (result.output ?? result.error ?? '').slice(0, 500)
      clawDb.insertToolCallLog({
        tenantId: ac.tenantId,
        userId: ac.userId,
        agentId: ac.agentId,
        sessionId: ac.sessionId ?? 0,
        taskId: ac.taskId,
        toolName,
        toolCallId: context.toolCallId,
        args: argsSnippet,
        result: resultSnippet,
        success: result.success,
        source,
        meta: { ...(context.meta ?? {}), ...(source ? { source } : {}) },
        startedAt,
        finishedAt,
        durationMs: Date.parse(finishedAt) - Date.parse(startedAt),
      })
    } catch (err) {
      // logging should never break tool execution
      context.agentContext.logger.error({ err }, 'Failed to log tool call')
    }
  }

  /** List all registered tool names */
  listTools(): string[] {
    return Array.from(this.tools.keys())
  }

  /** Returns empty — all tools are now flat single-purpose tools with no sub-actions */
  listToolActions(): string[] {
    return []
  }

  /**
   * Apply role permissions to inject memory tools.
   * - AGENT_DEFAULT_TOOLS are always injected for every agent (no config needed).
   * - memory_global_get / memory_global_update are controlled by the permissions block.
   */
  getEffectiveAllowedTools(
    allowedTools: string[],
    permissions: Permissions
  ): string[] {
    const GLOBAL_MEMORY_TOOLS = ['memory_global_get', 'memory_global_update']
    const ALWAYS_TOOLS = AGENT_DEFAULT_TOOLS as unknown as string[]

    // Compute permitted global memory tools from permissions
    const permitted: string[] = []
    if (permissions.globalMemoryRead) permitted.push('memory_global_get')
    if (permissions.globalMemoryUpdate) permitted.push('memory_global_update')

    // Explicit list: strip global memory entries, inject always-on tools + permitted global memory tools
    const base = allowedTools.filter((t) => !GLOBAL_MEMORY_TOOLS.includes(t))
    const extra = ALWAYS_TOOLS.filter((t) => !base.includes(t))
    return [...new Set([...base, ...extra, ...permitted])]
  }
}

/** Singleton tool registry shared across the bot system (lazy init) */
let _toolRegistry: ToolRegistry | null = null

export function getToolRegistry(): ToolRegistry {
  if (!_toolRegistry) {
    _toolRegistry = new ToolRegistry()
  }
  return _toolRegistry
}

export const toolRegistry = new Proxy({} as ToolRegistry, {
  get(_target, prop: string | symbol) {
    const registry = getToolRegistry() as unknown as Record<
      string | symbol,
      unknown
    >
    const value = registry[prop]
    return typeof value === 'function'
      ? (value as (...args: unknown[]) => unknown).bind(getToolRegistry())
      : value
  },
})
