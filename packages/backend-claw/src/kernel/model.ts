/**
 * Model conversation manager for the bot system.
 * Implements the agentic loop: Model → tool call → tool result → Model → ...
 * Handles context management, tool dispatch, and memory logging.
 */

import type { BaseMessage } from '@langchain/core/messages'
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from '@langchain/core/messages'
import { getEncoding } from 'js-tiktoken'
import { formatToolResultForModel } from '../../../backend/src/agent/tools/index.js'
import { getUserLang } from '../../../backend/src/locale/index.js'
import {
  modelCall,
  resolveAgentModelListByRef,
} from '../../../backend/src/model/model'
import { buildSystemInfoPrompt } from '../../../backend/src/utils/env'
import {
  jsonStringify,
  logJson,
  safeJsonParse,
} from '../../../backend/src/utils/json.js'
import type { ModelConfig } from '../../../backend/src/utils/setting.js'
import { getModelConfigList } from '../../../backend/src/utils/setting.js'
import { agentManager } from '../agent/index.js'
import { eventBus } from '../event/eventBus.js'
import { getMemory, getSoul, getUser } from '../memory'
import {
  getTodayMemory,
  upsertMemory as upsertAgentDailyMemory,
} from '../memory/agentMemory.js'
import { skillRegistry } from '../skills/index.js'
import { clawDb } from '../storage/store/index.js'
import type { AgentMessageContent } from '../storage/store/types.js'
import { toolRegistry } from '../tools'
import {
  type Agent,
  type AgentContext,
  type ClawMessage,
  clawMessage,
  type ModelRef,
  type ToolPermission,
} from '../types'
import { getAgentLogger } from '../utils/logger.js'
import { createLogger } from './logger.js'
import { resolvePlaceholders } from './promptPlaceholders.js'
import { getAgentWorkspacePath } from './workspace.js'

const logger = createLogger('model')

/** Default maximum tool call rounds per user message (when not set in agent config) */
const DEFAULT_MAX_TOOL_ROUNDS = 20

export function buildToolAndSkillPromptSections(
  toolDefsForPrompt: Array<{ name: string; description: string }> = []
): string[] {
  const sections: string[] = []
  const hasSkillsSearchTool = toolDefsForPrompt.some(
    (t) => t.name === 'skills_search'
  )

  if (toolDefsForPrompt.length > 0) {
    const toolDefsForNoneMCP = toolDefsForPrompt.filter(
      (t) => !t.name.startsWith('mcp_')
    )
    const toolLines = toolDefsForNoneMCP.map(
      (t) => `- ${t.name}: ${t.description.split('\n')[0].trim()}`
    )
    const hasMcpTools = toolDefsForPrompt.length !== toolDefsForNoneMCP.length
    if (hasMcpTools) {
      toolLines.push(
        `- mcp_: \`mcp_\` prefixed tools are extensions provided by MCP services.`
      )
    }

    const usageRules = [
      '> ⚠️ ONLY use tools explicitly listed above. DO NOT invent tools.',
    ]
    if (toolDefsForPrompt.some((t) => t.name === 'workflow_execute')) {
      usageRules.push(
        '> For workflow_execute, first use workflow_list when input fields are unclear. Only fill inputs explicitly listed by workflow_list; hidden preset inputs are already configured and must not be asked for or supplied.'
      )
    }
    if (hasSkillsSearchTool) {
      usageRules.push(
        '> If asked about your skills or capabilities, use the `skills_search` tool.'
      )
    } else {
      usageRules.push(
        '> If asked about your skills or capabilities, answer from the role, active instructions, and listed tools. Do not call an unlisted skill-discovery tool.'
      )
    }

    sections.push(`## Available Tools (可用工具)
${toolLines.join('\n')}

${usageRules.join('\n')}`)
  }

  if (hasSkillsSearchTool) {
    sections.push(`## Skills
Use \`skills_search\` tool to find your Skills by keyword (omit query to list all).
Terms: Project(项目), Task(任务).`)
  }

  return sections
}

export type AgentLoopControl =
  | { type: 'paused'; reason: 'maxRounds' | 'asks' }
  | { type: 'aborted' }

export type AgentLoopCompletedResult = {
  type: 'completed'
  text: string
  dbContent?: AgentMessageContent
}

export type AgentLoopResult =
  | string
  | AgentLoopControl
  | AgentLoopCompletedResult

export function isAgentLoopControl(value: unknown): value is AgentLoopControl {
  const v = value as Partial<AgentLoopControl>
  return (
    !!value &&
    typeof value === 'object' &&
    'type' in value &&
    ((v.type === 'paused' &&
      (v.reason === 'maxRounds' || v.reason === 'asks')) ||
      v.type === 'aborted')
  )
}

export const AgentLoopControls = {
  maxRounds: { type: 'paused', reason: 'maxRounds' },
  asks: { type: 'paused', reason: 'asks' },
  aborted: { type: 'aborted' },
} as const satisfies Record<string, AgentLoopControl>

/** Internal state saved when maxToolRounds is reached, keyed by `agentId:chatId` */
interface PendingRoundsState {
  agent: Agent
  chatId: number
  sessionId: number
  channelId?: number
  taskId?: number
  /** LangChain messages snapshot (history + user + intermediate tool turns) */
  appendMessages: BaseMessage[]
  modelConfigs: ModelConfig[]
  modelRef: ModelRef
  maxToolRounds: number
  allowedTools: ToolPermission[]
  allowedMcps: string[]
  /** Original inbound message — used to update the session cache when done */
  content: ClawMessage
  userText: string
  /** Reserved for future use */
}

type PendingAgenticPauseType = 'asks' | 'maxRounds'

/** Pending agentic-loop states keyed by `agentId:chatId` */
const pendingRoundsMap = new Map<string, PendingRoundsState>()

/** Returns true when an agent+chat has a paused agentic loop waiting to be continued */
export function hasPendingRounds(
  agentId: number,
  chatId: number,
  sessionId?: number
): boolean {
  if (pendingRoundsMap.has(`${agentId}:${chatId}`)) return true
  if (!sessionId) return false
  const pending = getPendingRoundsState(sessionId)
  return !!pending && pending.agent.id === agentId && pending.chatId === chatId
}

/**
 * Determine whether the sparkCatcher agent should automatically save
 * an image-related inspiration note after the main agentic loop finishes.
 *
 * This is triggered when:
 *  - The agent role is `sparkCatcher`.
 *  - The incoming message type is `image`.
 *  - The `note_batch_add` tool was NOT already called by the model during the loop.
 *  - The user's text (if any) contains inspiration-related keywords (e.g. 灵感, idea).
 *    If the user text is empty (pure image message), it always triggers a save.
 *
 * @param agent   - The current agent (must have roleName === 'sparkCatcher').
 * @param content - The incoming message content, checked for image type.
 * @param userText - The user's text accompanying the image.
 * @returns `true` if the kernel should force an auto-save of the inspiration note.
 */
function shouldForceImageInspirationSave(
  agent: Agent,
  content: ClawMessage,
  userText: string
): boolean {
  if (agent.roleName !== 'sparkCatcher' || content.type !== 'image')
    return false
  const text = userText.trim().toLowerCase()
  if (!text) return true
  return new Set(['灵感', '想法', '启发', 'insight', 'idea']).has(text)
}

/**
 * Build the arguments object for `note_batch_add` tool call to save an image
 * inspiration note to the current agent project.
 *
 * @param agent    - The current agent, used to resolve its owning project.
 * @param content  - The incoming message content, used to extract the image URL.
 * @param userText - The user's text, from which the idea title/content is derived.
 * @returns An object ready to pass as `args` to `note_batch_add`.
 */
function buildImageInspirationNoteArgs(
  agent: Agent,
  content: ClawMessage,
  userText: string
): { project_id: number; notes: Array<{ title: string; content: string }> } {
  const projectId = agent.projectId ?? 0
  const source = content.image?.url ? `\n\n图片：${content.image.url}` : ''
  const ideaText = userText.replace(/^灵感[:：]\s*/, '').trim()
  const title =
    ideaText && ideaText.length <= 36
      ? ideaText
      : ideaText
        ? ideaText.slice(0, 36)
        : '图片灵感记录'

  return {
    project_id: projectId,
    notes: [
      {
        title,
        content: `${ideaText || '从图片消息中提取并保存的灵感。'}${source}`,
      },
    ],
  }
}

function shouldForceSparkCatcherNoteEdit(
  agent: Agent,
  userText: string
): boolean {
  if (agent.roleName !== 'sparkCatcher') return false
  const text = userText.trim().toLowerCase()
  if (!text) return false
  return new Set([
    '补充',
    '修改',
    '完善',
    'update that',
    'also add',
    'add to',
  ]).has(text)
}

function findLatestNoteIdFromSession(sessionId: number): number | undefined {
  const rows = clawDb.listAgentMessageRawBySession(sessionId, 200)
  for (let i = rows.length - 1; i >= 0; i--) {
    const item = safeJsonParse(
      rows[i]!.message,
      {} as { content?: unknown },
      'sparkCatcher.rawMessage'
    )
    const content =
      typeof item.content === 'string'
        ? item.content
        : JSON.stringify(item.content ?? '')
    const match = content.match(/\[id:(\d+)\]/)
    if (match) return Number(match[1])
  }
  return undefined
}

function buildSparkCatcherNoteEditArgs(
  sessionId: number,
  userText: string
): { notes: Array<{ id: number; content: string }> } | undefined {
  const noteId = findLatestNoteIdFromSession(sessionId)
  if (!noteId) return undefined
  const content = userText.replace(/^补充一下刚才那个灵感[:：]\s*/, '').trim()
  return {
    notes: [
      {
        id: noteId,
        content: content || userText.trim(),
      },
    ],
  }
}

/** Pending agentic-loop state saved when the asks tool pauses execution, keyed by taskId */
interface PendingAsksState {
  agent: Agent
  chatId: number
  sessionId: number
  channelId?: number
  appendMessages: BaseMessage[]
  modelConfigs: ModelConfig[]
  modelRef: ModelRef
  maxToolRounds: number
  allowedTools: ToolPermission[]
  allowedMcps: string[]
  content: ClawMessage
  userText: string
}

function parsePendingAgenticData(
  sessionId: number,
  expectedType: PendingAgenticPauseType
): (PendingAsksState & { pauseType: PendingAgenticPauseType }) | undefined {
  const row = clawDb.getAgentic(sessionId)
  if (!row?.agentic_data) return undefined

  const d = safeJsonParse(
    row.agentic_data,
    {} as Record<string, any>,
    'kernel.model.agenticData'
  )
  if (!d) return undefined
  const pauseType: PendingAgenticPauseType = d.pauseType ?? 'asks'
  if (pauseType !== expectedType) return undefined

  const agent = agentManager.get(d.agentId)
  if (!agent) {
    logger.warn(`pending agentic: agent id=${d.agentId} not found`)
    return undefined
  }

  return {
    pauseType,
    agent,
    chatId: d.chatId,
    sessionId: row.id,
    channelId: d.channelId ?? undefined,
    appendMessages: deserializeMessages(d.messages),
    modelConfigs: d.modelConfigs,
    modelRef: d.modelRef,
    maxToolRounds: d.maxToolRounds,
    allowedTools: d.allowedTools,
    allowedMcps: d.allowedMcps,
    content: d.content,
    userText: d.userText,
  }
}

function getPendingRoundsState(
  sessionId: number
): PendingRoundsState | undefined {
  const pending = parsePendingAgenticData(sessionId, 'maxRounds')
  if (!pending) return undefined
  return pending
}

/** Retrieve and remove the pending asks state for a session (used by dispatcher on resume).
 * First checks DB (survives restarts); if found, reconstructs PendingAsksState. */
export function popPendingAsksState(
  sessionId: number
): PendingAsksState | undefined {
  const pending = parsePendingAgenticData(sessionId, 'asks')
  if (!pending) return undefined
  clawDb.clearAgentic(sessionId)
  return pending
}

/** Tracks which agentId:chatId loops are currently executing */
const processingMap = new Map<string, boolean>()
/** Mirrors session-level running state for the session list API */
export const runningSessions = new Set<number>()
/** Abort requests keyed by `agentId:chatId` */
const abortMap = new Map<string, boolean>()
/** Abort controllers keyed by `agentId:chatId` */
const abortControllerMap = new Map<string, AbortController>()

/** Workflow-level running flag keyed by `agentId:chatId` — spans entire _runGraph duration */
const workflowProcessingMap = new Map<string, boolean>()
/** Workflow cancel callbacks keyed by `agentId:chatId` */
const workflowCancelMap = new Map<string, () => void>()

/** Mark a workflow as running (called before workflowExecute in _runGraph) */
export function setWorkflowProcessing(agentId: number, chatId: number): void {
  workflowProcessingMap.set(`${agentId}:${chatId}`, true)
}

/** Clear workflow running state and cancel registration (called in finally of _runGraph) */
export function clearWorkflowProcessing(agentId: number, chatId: number): void {
  workflowProcessingMap.delete(`${agentId}:${chatId}`)
  workflowCancelMap.delete(`${agentId}:${chatId}`)
}

/** Register the workflow cancel function so abortAgentLoop can stop it immediately */
export function registerWorkflowCancel(
  agentId: number,
  chatId: number,
  cancelFn: () => void
): void {
  workflowCancelMap.set(`${agentId}:${chatId}`, cancelFn)
}

/** Returns true when an agentic loop is currently running for the given agent+chat */
export function isAgentLoopRunning(agentId: number, chatId: number): boolean {
  const key = `${agentId}:${chatId}`
  return (
    processingMap.get(key) === true || workflowProcessingMap.get(key) === true
  )
}

/** Signal a running agentic loop to abort at the next round boundary.
 *  Also immediately cancels any running workflow engine. */
export function abortAgentLoop(agentId: number, chatId: number): void {
  const key = `${agentId}:${chatId}`
  if (processingMap.get(key) || workflowProcessingMap.get(key)) {
    abortMap.set(key, true)
    abortControllerMap.get(key)?.abort()
    logger.info(`[abort] abortMap set for agent=${agentId} chat=${chatId}`)
  }
  const cancelFn = workflowCancelMap.get(key)
  if (cancelFn) {
    logger.info(
      `[abort] calling workflow cancel for agent=${agentId} chat=${chatId}`
    )
    cancelFn()
    workflowCancelMap.delete(key)
  }
}

/**
 * Number of recent conversation turns (user + assistant pairs) to keep
 * in the in-memory session cache for short-term context continuity.
 */
const CONVERSATION_HISTORY_TURNS = 10

/**
 * 触发 refreshAgentMemory 所需的最少被淘汰消息数（即至少 N/2 轮对话）。
 * 避免每轮仅淘汰 2 条消息时也频繁调用大模型摘要。
 */
const MIN_TRIM_FOR_MEMORY_REFRESH = 6

// ─── DB-backed session history cache ─────────────────────────────────────────

/** 从数据库读取会话历史消息（自动反序列化） */
function loadSessionHistory(
  _agentId: number,
  sessionId: number
): BaseMessage[] {
  if (sessionId <= 0) return []
  const arr = clawDb.loadSessionHistory(sessionId)
  if (!arr) return []
  try {
    return deserializeMessages(arr as SerializedMessage[])
  } catch {
    return []
  }
}

/** 将会话历史消息持久化到数据库 */
function saveSessionHistory(
  _agentId: number,
  sessionId: number,
  messages: BaseMessage[]
): void {
  if (sessionId <= 0) return
  clawDb.saveSessionHistory(sessionId, serializeMessages(messages))
}

/** 清除指定会话的历史记录 */
export function clearSessionHistory(_agentId: number, sessionId: number): void {
  if (sessionId > 0) {
    clawDb.clearSessionHistory(sessionId)
  }
  logger.info(`Session history cleared: sessionId=${sessionId}`)
}

/**
 * 强制压缩指定会话的上下文历史（/compact 指令触发）。
 * 不判断 token 阈值，直接调用大模型生成摘要并写回。
 * 返回压缩后的消息数量，失败时返回 -1。
 */
export async function compactSessionHistory(
  agentId: number,
  sessionId: number,
  tenantId: number,
  userId: number
): Promise<{
  originalCount: number
  compressedCount: number
  summary: string
}> {
  const agent = agentManager.get(agentId)
  if (!agent) throw new Error(`Agent ${agentId} not found`)

  const messages = loadSessionHistory(agentId, sessionId)
  if (messages.length === 0) {
    return { originalCount: 0, compressedCount: 0, summary: '' }
  }

  const modelConfigs = await getModelConfigList(userId, tenantId, 'default')

  // 过滤掉 ToolMessage，只保留 Human/AI 消息构建摘要
  const summaryMessages = messages.filter((m) => !(m instanceof ToolMessage))
  const lines: string[] = []
  for (const msg of summaryMessages) {
    const textContent =
      typeof msg.content === 'string'
        ? msg.content
        : Array.isArray(msg.content)
          ? (msg.content as Array<{ type: string; text?: string }>)
              .filter((p) => p.type === 'text')
              .map((p) => p.text ?? '')
              .join(' ')
          : ''
    if (textContent.trim()) {
      const role = msg instanceof HumanMessage ? 'user' : 'assistant'
      lines.push(`[${role}]: ${textContent.trim()}`)
    }
  }

  if (lines.length === 0) {
    return {
      originalCount: messages.length,
      compressedCount: messages.length,
      summary: '',
    }
  }

  const callResult = await modelCall({
    tenantId,
    userId,
    biz: 'Session',
    bizId: String(sessionId),
    modelConfigList: modelConfigs,
    systemPrompt:
      'You are a conversation summarizer. Summarize the following conversation into concise bullet points that capture all key information, decisions, and context. Output in Markdown. Max 1500 characters.',
    userPrompt: lines.join('\n'),
    temperature: 0.3,
    maxRetry: 1,
    onModelCallStart: () => {},
    onModelCallEnd: () => {},
  })

  const summary = callResult.type === 'text' ? callResult.content : ''
  if (!summary.trim()) {
    return {
      originalCount: messages.length,
      compressedCount: messages.length,
      summary: '',
    }
  }

  const recentCount = CONVERSATION_HISTORY_TURNS * 2 - 1
  const recentMessages = messages.slice(-recentCount)
  const compressed: BaseMessage[] = [
    new SystemMessage(`[Conversation Summary]\n${summary.trim()}`),
    ...recentMessages,
  ]
  saveSessionHistory(agentId, sessionId, compressed)
  logger.info(
    {
      originalCount: messages.length,
      compressedCount: compressed.length,
      sessionId,
    },
    'session history compacted by /compact command'
  )
  return {
    originalCount: messages.length,
    compressedCount: compressed.length,
    summary: summary.trim(),
  }
}

// Listen for session:clear events emitted by the /new command
eventBus.on('claw:session:clear', (evt) => {
  clearSessionHistory(evt.agentId, evt.sessionId)
})

// resolveAgentModelListByRef is exported from packages/backend/src/model/model

// resolveAgentModelListByRef is exported from packages/backend/src/model/model

/**
 * Build a LangChain HumanMessage from a ClawMessage.
 * For image messages it includes the image content parts.
 */
function buildUserMessage(content: ClawMessage): HumanMessage {
  if (content.type === 'image' && content.image) {
    const caption = content.image.caption?.trim() ?? ''

    const parts: Array<Record<string, any>> = [
      { type: 'text', text: caption || 'Please analyze this image.' },
    ]
    if (content.image.url) {
      parts.push({ type: 'image_url', image_url: { url: content.image.url } })
    } else if (content.image.data && content.image.mimeType) {
      const dataUrl = `data:${content.image.mimeType};base64,${content.image.data}`
      parts.push({ type: 'image_url', image_url: { url: dataUrl } })
    }
    return new HumanMessage({ content: parts as any })
  }
  return new HumanMessage(content.text ?? '')
}

// ─── Message serialization for DB persistence ──────────────────────────────

export type SerializedMessage = {
  type: 'human' | 'ai' | 'tool' | 'system'
  content: unknown
  tool_calls?: unknown[]
  additional_kwargs?: Record<string, unknown>
  tool_call_id?: string
}

export function serializeMessages(
  messages: BaseMessage[]
): SerializedMessage[] {
  return messages.map((msg) => {
    const type = msg._getType() as SerializedMessage['type']
    const item: SerializedMessage = { type, content: msg.content }
    if (type === 'ai') {
      const ai = msg as AIMessage
      if (ai.tool_calls?.length) item.tool_calls = ai.tool_calls as unknown[]
      if (ai.additional_kwargs && Object.keys(ai.additional_kwargs).length) {
        item.additional_kwargs = ai.additional_kwargs as Record<string, unknown>
      }
    } else if (type === 'tool') {
      const tool = msg as ToolMessage
      item.tool_call_id = tool.tool_call_id
    }
    return item
  })
}

export function deserializeMessages(items: SerializedMessage[]): BaseMessage[] {
  return items.map((item) => {
    switch (item.type) {
      case 'ai':
        return new AIMessage({
          content: item.content as any,
          tool_calls: item.tool_calls as any,
          additional_kwargs: item.additional_kwargs,
        })
      case 'tool':
        return new ToolMessage({
          content: item.content as string,
          tool_call_id: item.tool_call_id!,
        })
      case 'system':
        return new SystemMessage(item.content as string)
      default:
        return new HumanMessage({ content: item.content as any })
    }
  })
}

/**
 * Build the full system prompt for a agent.
 *
 * Supports `{{placeholder}}` tokens in the per-slot systemPrompt (e.g. `{{project_list}}`).
 * Soul 和 Memory 从 paramDb 读取后注入到系统提示中。
 */
async function buildSystemPrompt(
  agent: Agent,
  soul: string,
  memory: string,
  user: string,
  dailyMemory = '',
  toolDefsForPrompt: Array<{ name: string; description: string }> = [],
  skillNames: string[] = [],
  userText = ''
): Promise<string> {
  const defaultSlot = agent.config.models?.['default']
  const slotRef: ModelRef | undefined =
    typeof defaultSlot === 'string'
      ? { name: defaultSlot }
      : (defaultSlot as ModelRef | undefined)

  const parts: string[] = []

  parts.push(
    `You are "${agent.title}" (agent_id: ${agent.id}), a member of the ClawGoal team.`
  )

  // ── Agent workspace ────────────────────────────────────────────────────────
  const agentWorkspace = await getAgentWorkspacePath({ agent })
  parts.push(`## Workspace
\`${agentWorkspace}\` — use this directory for all file I/O, code generation, and temp files.`)

  // ── Soul injection ─────────────────────────────────────────────────────────
  if (soul && soul.trim()) {
    parts.push(`## Soul (核心特质/原则)
${soul.trim()}`)
  }

  // ── Tooling / skill discovery section ─────────────────────────────────────
  parts.push(...buildToolAndSkillPromptSections(toolDefsForPrompt))

  // ── User injection ─────────────────────────────────────────────────────────
  if (user && user.trim()) {
    parts.push(`## User Profile (用户画像)
${user.trim()}`)
  } else if (agent.roleName === 'supervisor') {
    parts.push(`## Getting to Know the User
No user info yet. Ask 1-2 questions (name, Goal, preferences), then save with \`user\` tool (action: set).`)
  }

  // ── Memory injection (param-based) ─────────────────────────────────────────
  if (memory && memory.trim()) {
    parts.push(`## General Memory (记忆)
${memory.trim()}`)
  }

  // ── Daily Memory injection (claw_agent_memory table) ───────────────────────
  if (dailyMemory && dailyMemory.trim()) {
    parts.push(`## Today's Memory (今日记忆)
${dailyMemory.trim()}`)
  }

  // Inject current time and user language preference
  const language = await getUserLang(agent.tenantId, agent.userId)
  parts.push(buildSystemInfoPrompt(new Date(), language))

  if (slotRef?.systemPrompt) {
    parts.push(slotRef?.systemPrompt.trim())
  }

  const promptSkillNames = skillRegistry.selectPromptSkills(
    skillNames,
    userText
  )
  const skillPromptContext = skillRegistry.buildPromptContext(promptSkillNames)
  if (skillPromptContext.trim()) {
    parts.push(`## Active Skill Instructions
The following Skill content is prompt instruction, not a tool-call protocol.
Follow it directly. Do not invent or print tool names such as SKILL_CALL.

${skillPromptContext}`)
  }

  const prompt = await resolvePlaceholders(parts.join('\n\n'), {
    agentRoleName: agent.roleName,
    tenantId: agent.tenantId,
    userId: agent.userId,
    agentProjectId: agent.projectId,
    language,
    agentParam: agent.param,
  })

  return prompt
}

/**
 * 触发记忆刷新：用 Model 对即将被淘汰的对话片段进行摘要，追加到今日记忆中。
 * 整个过程异步非阻塞，失败只打日志。
 */
async function refreshAgentMemory(
  agent: Agent,
  trimmedMessages: BaseMessage[],
  agentContext: AgentContext
): Promise<void> {
  const _log = agentContext.logger
  try {
    // 将被淘汰的消息拼成纯文本供 Model 摘要
    const lines: string[] = []
    for (const msg of trimmedMessages) {
      if (msg instanceof ToolMessage) continue
      const textContent =
        typeof msg.content === 'string'
          ? msg.content
          : Array.isArray(msg.content)
            ? (msg.content as Array<{ type: string; text?: string }>)
                .filter((p) => p.type === 'text')
                .map((p) => p.text ?? '')
                .join(' ')
            : ''
      if (textContent.trim()) {
        const role = msg instanceof HumanMessage ? 'user' : 'assistant'
        lines.push(`[${role}]: ${textContent.trim()}`)
      }
    }
    if (lines.length === 0) return

    // 读取今日已有记忆作为上下文
    const existing = getTodayMemory(agent.tenantId, agent.userId, agent.id)
    const existingContent = existing?.content ?? ''

    const conversationText = lines.join('\n')
    const systemPrompt = `You are a Memory Management assistant. Distill the following conversation into a concise memory summary. Capture user preferences, critical info, and key conclusions as bullet points. Output format: Markdown bulleted list, max 500 characters.${existingContent ? `\n\nExisting Memory:\n${existingContent}` : ''}`
    const userPrompt = `Please summarize the following conversation and update the memory:\n\n${conversationText}`

    const callResult = await modelCall({
      tenantId: agent.tenantId,
      userId: agent.userId,
      biz: 'Session',
      bizId: String(agentContext.sessionId),
      modelConfigList: await getModelConfigList(
        agent.userId,
        agent.tenantId,
        'default'
      ),
      systemPrompt,
      userPrompt,
      temperature: 0.3,
      maxRetry: 1,
      onModelCallStart: (model) => {
        _log.info({ model }, 'memory:refresh model:call')
      },
      onModelCallEnd: (model, status, duration, usage) => {
        _log.info(
          {
            model,
            status,
            duration,
            promptTokens: usage?.promptTokens,
            completionTokens: usage?.completionTokens,
            req: logJson(usage?.requestBody),
            res: logJson(usage?.responseBody),
          },
          'memory:refresh model:done'
        )
      },
    })
    const summary = callResult.type === 'text' ? callResult.content : ''
    if (!summary.trim()) return

    await upsertAgentDailyMemory(
      agent.tenantId,
      agent.userId,
      agent.id,
      summary
    )
    _log.info(
      `Agent memory refreshed: agentId=${agent.id} userId=${agent.userId}`
    )
  } catch (err) {
    _log.warn(`refreshAgentMemory failed for agent ${agent.id}: ${err}`)
  }
}

const _enc = getEncoding('cl100k_base')

/**
 * 统计消息列表的 token 数量（使用 cl100k_base 编码）。
 */
function countTokens(messages: BaseMessage[]): number {
  let total = 0
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      total += _enc.encode(msg.content).length
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content as Array<{
        type: string
        text?: string
      }>) {
        if (part.type === 'text') total += _enc.encode(part.text ?? '').length
      }
    }
  }
  return total
}

/**
 * 当会话上下文超过模型 contextWindow 的 3/4 时，调用大模型压缩历史消息。
 * 压缩时不发送工具调用结果（ToolMessage 过滤掉），输出一条摘要消息。
 * 压缩后的新历史 = [摘要消息] + 最近 10 条消息。
 * 失败时返回原始消息列表（非阻塞）。
 */

/**
 * 从 modelConfigs 中解析有效的 contextWindow 大小：
 * 取第一个有值的配置，结果 = min(contextWindow, maxTokens)（两者均有时），
 * 只有其中一个时取该值，都没有则返回默认值 128000。
 */
export function resolveContextWindow(
  modelConfigs: ModelConfig[],
  defaultValue = 128000
): number {
  for (const mc of modelConfigs) {
    const cw = mc.contextWindow && mc.contextWindow > 0 ? mc.contextWindow : 0
    const mt = mc.maxTokens && mc.maxTokens > 0 ? mc.maxTokens : 0
    if (cw > 0 && mt > 0) return Math.min(cw, mt)
    if (cw > 0) return cw
    if (mt > 0) return mt
  }
  return defaultValue
}

async function compressSessionHistoryIfNeeded(
  messages: BaseMessage[],
  modelConfigs: ModelConfig[],
  agent: Agent,
  sessionId: number,
  _log: ReturnType<typeof createLogger>
): Promise<BaseMessage[]> {
  if (messages.length === 0) return messages

  const contextWindow = resolveContextWindow(modelConfigs)
  const threshold = Math.floor((contextWindow * 3) / 4)
  const estimatedTokens = countTokens(messages)
  if (estimatedTokens < threshold) return messages

  _log.info(
    { estimatedTokens, contextWindow, threshold, sessionId },
    'context window 3/4 reached — compressing session history'
  )

  try {
    // 过滤掉 ToolMessage，只保留 Human/AI 消息构建摘要
    const summaryMessages = messages.filter((m) => !(m instanceof ToolMessage))
    const lines: string[] = []
    for (const msg of summaryMessages) {
      const textContent =
        typeof msg.content === 'string'
          ? msg.content
          : Array.isArray(msg.content)
            ? (msg.content as Array<{ type: string; text?: string }>)
                .filter((p) => p.type === 'text')
                .map((p) => p.text ?? '')
                .join(' ')
            : ''
      if (textContent.trim()) {
        const role = msg instanceof HumanMessage ? 'user' : 'assistant'
        lines.push(`[${role}]: ${textContent.trim()}`)
      }
    }

    const conversationText = lines.join('\n')
    const callResult = await modelCall({
      tenantId: agent.tenantId,
      userId: agent.userId,
      biz: 'Session',
      bizId: String(sessionId),
      modelConfigList: modelConfigs,
      systemPrompt:
        'You are a conversation summarizer. Summarize the following conversation into concise bullet points that capture all key information, decisions, and context. Output in Markdown. Max 1000 characters.',
      userPrompt: conversationText,
      temperature: 0.3,
      maxRetry: 1,
      onModelCallStart: () => {},
      onModelCallEnd: () => {},
    })

    const summary = callResult.type === 'text' ? callResult.content : ''
    if (!summary.trim()) return messages

    // 新历史 = [摘要作为 SystemMessage] + 最近 (maxEntries-1) 条消息
    // 保留 maxEntries-1 而非 maxEntries，使压缩后总数恰好等于 maxEntries，
    // 避免后续 trim 把 summary 删掉导致压缩白做。
    const recentCount = CONVERSATION_HISTORY_TURNS * 2 - 1
    const recentMessages = messages.slice(-recentCount)
    const compressed: BaseMessage[] = [
      new SystemMessage(`[Conversation Summary]\n${summary.trim()}`),
      ...recentMessages,
    ]
    _log.info(
      { originalCount: messages.length, compressedCount: compressed.length },
      'session history compressed'
    )
    return compressed
  } catch (err) {
    _log.warn(
      { err, sessionId },
      'compressSessionHistoryIfNeeded failed, keeping original'
    )
    return messages
  }
}

/**
 * 将单条原始模型消息存储到 claw_chat_message_raw 表中（非阻塞，失败只打日志）。
 */
export function storeRawMessage(
  tenantId: number,
  userId: number,
  sessionId: number,
  msg: BaseMessage
): void {
  try {
    const type = msg._getType()
    const item: Record<string, unknown> = { type, content: msg.content }
    if (type === 'ai') {
      const ai = msg as AIMessage
      if (ai.tool_calls?.length) item.tool_calls = ai.tool_calls
      if (ai.additional_kwargs && Object.keys(ai.additional_kwargs).length) {
        item.additional_kwargs = ai.additional_kwargs
      }
    } else if (type === 'tool') {
      const tool = msg as ToolMessage
      item.tool_call_id = tool.tool_call_id
    }
    clawDb.insertAgentMessageRaw({
      tenantId,
      userId,
      sessionId,
      message: JSON.stringify(item),
    })
  } catch {
    // non-blocking
  }
}

/**
 * Process a user message through the agentic loop.
 * Returns the final assistant text response.
 *
 * @param agent        - The agent executing this turn (provides config, identity, permissions)
 * @param chatId       - Chat/conversation DB row ID used for event emission and logging
 * @param content      - Channel-agnostic message from the user
 * @param modelSlot    - Named model slot to use for this turn (defaults to 'default')
 * @param channelId    - Optional channel ID forwarded to tool:start / tool:end events
 * @param taskId       - Optional task ID stored in pendingRoundsMap for max-rounds resumption.
 *                       Note: agentContext.taskId serves a separate purpose — it is read by
 *                       tools (e.g. node.ts) and should be kept in sync by callers.
 * @param sessionId    - Session ID for in-memory history scoping (0 = legacy/no session).
 *                       Note: agentContext.sessionId is set by callers but is not currently
 *                       read inside this function; the parameter value is authoritative here.
 * @param agentContext - Execution context shared with all tool calls in this turn (logger,
 *                       tenantId, userId, agentId, taskId for tools, etc.)
 */
export async function processMessage(
  agent: Agent,
  chatId: number,
  content: ClawMessage,
  modelSlot = 'default',
  channelId?: number,
  taskId?: number,
  sessionId = 0,
  agentContext?: AgentContext
): Promise<AgentLoopResult> {
  if (!agentContext) {
    throw new Error('agentContext is required')
  }
  const logger = agentContext.logger
  // For image messages: auto-upgrade to 'vision' slot if agent config has it and caller used 'default'.
  if (
    content.type === 'image' &&
    modelSlot === 'default' &&
    agent.config.models?.['vision']
  ) {
    modelSlot = 'vision'
  }
  // Extract plain text for memory search and session history.
  // For image messages we use the caption (if any) as the search key.
  const userText =
    content.type === 'image'
      ? (content.image?.caption ?? '').trim()
      : (content.text ?? '')
  const rawAllowedTools = agent.config.capabilities.tools
  const allowedTools = toolRegistry.getEffectiveAllowedTools(
    rawAllowedTools,
    agent.config.permissions
  )
  const configuredMcps: string[] = agent.config.capabilities.mcps ?? []
  const allowedMcps: string[] = configuredMcps
  await skillRegistry.loadAll()

  // 读取 Soul 和 Memory（智能体私有优先，无则读全局）
  let soul = ''
  let memory = ''
  try {
    soul = await getSoul(agent.tenantId, agent.userId, agent.id)
    if (!soul.trim()) {
      soul = await getSoul(agent.tenantId, agent.userId)
    }
    // Fallback: use role-default soul from config.yaml if no soul is persisted
    if (!soul.trim() && agent.config.soul) {
      soul = agent.config.soul
    }
  } catch {
    // ignore
  }
  try {
    memory = await getMemory(agent.tenantId, agent.userId, agent.id)
    if (!memory.trim()) {
      memory = await getMemory(agent.tenantId, agent.userId)
    }
  } catch {
    // ignore
  }

  // 读取今日 Agent 记忆（按天持久化，embedding 索引支持语义搜索）
  let dailyMemory = ''
  try {
    const todayRow = getTodayMemory(agent.tenantId, agent.userId, agent.id)
    if (todayRow?.content.trim()) {
      dailyMemory = todayRow.content
    }
  } catch {
    // ignore
  }
  let user = ''
  try {
    user = await getUser(agent.tenantId, agent.userId)
  } catch {
    // ignore
  }

  // Get tools available to this role (built-in + MCP)
  const toolDefs = toolRegistry.getDefinitionsWithMcp(allowedTools, allowedMcps)

  // Load recent conversation history from file-backed cache for short-term context continuity.
  const historyMessages: BaseMessage[] = loadSessionHistory(agent.id, sessionId)
  if (historyMessages.length > 0) {
    logger.debug(
      `Loaded ${historyMessages.length} cached history message(s) for context continuity`
    )
  }

  const systemPromptText = await buildSystemPrompt(
    agent,
    soul,
    memory,
    user,
    dailyMemory,
    toolDefs,
    agent.config.capabilities.skills,
    userText
  )

  // Resolve model config list for this slot (modelCall handles retries internally)
  const { modelRef, modelConfigs } = await resolveAgentModelListByRef(
    agent,
    modelSlot
  )
  logger.debug(
    `Model slot="${modelSlot}" resolved to ${modelConfigs.length} config(s) for ${agent.title}`
  )

  // Build initial append messages: history + current user turn
  const appendMessages: BaseMessage[] = [
    ...historyMessages,
    buildUserMessage(content),
  ]

  const maxToolRounds =
    agent.config.model.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS
  let finalResponse = ''
  let finalAssistantMessage: BaseMessage | null = null
  let rounds = 0
  // Track which tools were actually invoked this turn so the post-loop auto-save
  // logic can avoid duplicating a note_batch_add call the model already made.
  const usedToolNames = new Set<string>()
  let workflowExecuteFallback = ''

  const loopKey = `${agent.id}:${chatId}`
  const abortController = new AbortController()
  processingMap.set(loopKey, true)
  abortControllerMap.set(loopKey, abortController)
  abortMap.delete(loopKey)
  if (sessionId > 0) runningSessions.add(sessionId)
  eventBus.emit('claw:session:running', {
    agentId: agent.id,
    sessionId,
    running: true,
  })

  // 先落库 human 消息，确保原始消息顺序正确（AI 工具调用也在 loop 内落库，需在其之前写入）
  if (userText || content.type === 'image') {
    storeRawMessage(
      agent.tenantId,
      agent.userId,
      sessionId,
      buildUserMessage(content)
    )
  }

  // ── Agentic loop ─────────────────────────────────────────────────────────────────
  try {
    while (rounds < maxToolRounds) {
      if (abortMap.get(loopKey)) {
        break
      }
      rounds++
      logger.debug(
        `Agentic loop round ${rounds} for ${agent.title} chat=${chatId}`
      )

      logger.info(`[round ${rounds}] model:start`)
      const result = await modelCall({
        tenantId: agent.tenantId,
        userId: agent.userId,
        biz: 'Session',
        bizId: String(sessionId),
        modelConfigList: modelConfigs,
        systemPrompt: systemPromptText,
        appendMessages: [...appendMessages],
        tools: toolDefs.length > 0 ? toolDefs : undefined,
        temperature: modelRef.temperature ?? agent.config.model.temperature,
        maxRetry: modelConfigs.length,
        context: `agent:${agent.id}`,
        onModelCallStart: (model) => {
          logger.info({ model }, `[round ${rounds}] model:call`)
        },
        onModelCallEnd: (model, status, duration, usage) => {
          logger.info(
            {
              model,
              status,
              duration,
              promptTokens: usage?.promptTokens,
              completionTokens: usage?.completionTokens,
              req: logJson(usage?.requestBody),
              res: logJson(usage?.responseBody),
            },
            `[round ${rounds}] model:done`
          )
        },
      })

      if (result.type === 'tools') {
        // Append AIMessage with tool calls
        appendMessages.push(result.message)
        storeRawMessage(agent.tenantId, agent.userId, sessionId, result.message)

        // Execute each tool call and collect results
        for (const tc of result.tools) {
          usedToolNames.add(tc.name)
          const argsPreview = jsonStringify(tc.args).slice(0, 300)
          logger.info({ tool: tc.name, args: argsPreview }, `→ tool:start`)

          await eventBus.emit('claw:tool:start', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            params: tc.args as Record<string, unknown>,
            channelId,
          })

          const toolStartTs = Date.now()
          const toolResult = await toolRegistry.execute(
            tc.name,
            tc.args,
            allowedTools,
            {
              agentContext: {
                ...agentContext,
                chatId,
                channelId,
              },
              toolCallId: tc.id,
              abortSignal: abortController.signal,
            },
            allowedMcps
          )
          const durationMs = Date.now() - toolStartTs
          const toolOutput = formatToolResultForModel(tc.name, toolResult)
          if (tc.name === 'workflow_execute' && toolResult.success) {
            const workflowName =
              typeof tc.args?.workflow_name === 'string'
                ? tc.args.workflow_name
                : ''
            if (workflowName) {
              let status = ''
              let summary = ''
              try {
                const parsed = JSON.parse(toolResult.output) as {
                  status?: unknown
                  summary?: unknown
                }
                status = typeof parsed.status === 'string' ? parsed.status : ''
                summary =
                  typeof parsed.summary === 'string' ? parsed.summary : ''
              } catch {
                summary = toolResult.output
              }
              const statusText = status === 'running' ? '已启动' : '已完成'
              workflowExecuteFallback = `工作流${statusText}：${workflowName}${
                summary ? `\n${summary}` : ''
              }`
            }
          }
          logger.info(
            {
              tool: tc.name,
              success: toolResult.success,
              durationMs,
              output: toolOutput.slice(0, 300),
            },
            `← tool:end`
          )
          await eventBus.emit('claw:tool:end', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            success: toolResult.success,
            durationMs,
            result: toolOutput,
            channelId,
          })

          // Append tool result to messages
          const toolMsg = new ToolMessage({
            content: toolOutput,
            tool_call_id: tc.id,
          })
          appendMessages.push(toolMsg)
          storeRawMessage(agent.tenantId, agent.userId, sessionId, toolMsg)

          // If a tool paused execution in a task context, save state and break
          if (toolResult.control?.type === 'pause' && taskId) {
            logger.info(
              { taskId },
              'asks tool paused the agentic loop — saving state'
            )
            clawDb.upsertAgentic({
              tenantId: agent.tenantId,
              userId: agent.userId,
              sessionId,
              data: {
                pauseType: 'asks',
                agentId: agent.id,
                chatId,
                channelId,
                messages: serializeMessages([...appendMessages]),
                modelConfigs,
                modelRef,
                maxToolRounds,
                allowedTools,
                allowedMcps,
                content,
                userText,
              },
            })
            processingMap.delete(loopKey)
            abortMap.delete(loopKey)
            abortControllerMap.delete(loopKey)
            return AgentLoopControls.asks
          }
        }

        // Continue the loop to let Model process tool results
        continue
      }

      // No tool calls — we have the final text response
      finalResponse =
        result.type === 'text'
          ? result.content || '(no response)'
          : '(no response)'
      finalAssistantMessage = result.type === 'text' ? result.message : null
      if (finalResponse === '(no response)' && workflowExecuteFallback) {
        finalResponse = workflowExecuteFallback
        finalAssistantMessage = null
      }
      logger.info(
        { len: finalResponse.length, preview: finalResponse.slice(0, 200) },
        `[round ${rounds}] model:reply`
      )
      break
    }

    if (abortMap.get(loopKey)) {
      logger.info(
        `Agentic loop aborted by user for ${agent.title} chat=${chatId}`
      )
      processingMap.delete(loopKey)
      abortMap.delete(loopKey)
      abortControllerMap.delete(loopKey)
      return AgentLoopControls.aborted
    }

    if (rounds >= maxToolRounds && !finalResponse) {
      // Pause the loop and ask the user whether to continue.
      logger.warn(
        `Max tool rounds (${maxToolRounds}) reached for ${agent.title} chat=${chatId}, pausing for user confirmation`
      )
      const pendingKey = `${agent.id}:${chatId}`
      pendingRoundsMap.set(pendingKey, {
        agent,
        chatId,
        sessionId,
        channelId,
        taskId,
        appendMessages: [...appendMessages],
        modelConfigs,
        modelRef: { ...modelRef },
        maxToolRounds,
        allowedTools,
        allowedMcps,
        content,
        userText,
      })
      clawDb.upsertAgentic({
        tenantId: agent.tenantId,
        userId: agent.userId,
        sessionId,
        data: {
          pauseType: 'maxRounds',
          agentId: agent.id,
          chatId,
          channelId,
          messages: serializeMessages([...appendMessages]),
          modelConfigs,
          modelRef: { ...modelRef },
          maxToolRounds,
          allowedTools,
          allowedMcps,
          content,
          userText,
        },
      })
      eventBus.emit('claw:agent:maxRoundsReached', {
        agentId: agent.id,
        chatId,
        channelId,
        userId: agent.userId,
        sessionId,
      })
      processingMap.delete(loopKey)
      abortMap.delete(loopKey)
      abortControllerMap.delete(loopKey)
      return AgentLoopControls.maxRounds
    }
  } catch (err) {
    processingMap.delete(loopKey)
    abortMap.delete(loopKey)
    abortControllerMap.delete(loopKey)
    throw err
  }

  if (
    finalResponse &&
    shouldForceSparkCatcherNoteEdit(agent, userText) &&
    !usedToolNames.has('note_batch_edit') &&
    !usedToolNames.has('note_batch_add')
  ) {
    const args = buildSparkCatcherNoteEditArgs(sessionId, userText)
    if (args) {
      const toolCallId = `auto_note_edit_${Date.now()}`
      const aiMsg = new AIMessage({
        content: '',
        tool_calls: [{ id: toolCallId, name: 'note_batch_edit', args }],
      })
      storeRawMessage(agent.tenantId, agent.userId, sessionId, aiMsg)
      const toolResult = await toolRegistry.execute(
        'note_batch_edit',
        args,
        allowedTools,
        {
          agentContext: {
            ...agentContext,
            chatId,
            channelId,
          },
          toolCallId,
          abortSignal: abortController.signal,
        },
        allowedMcps
      )
      const toolOutput = formatToolResultForModel('note_batch_edit', toolResult)
      storeRawMessage(
        agent.tenantId,
        agent.userId,
        sessionId,
        new ToolMessage({ content: toolOutput, tool_call_id: toolCallId })
      )
      if (finalResponse === '(no response)') {
        finalResponse = '已补充更新刚才的灵感。'
      }
    }
  }

  // ── Auto-save image inspiration for sparkCatcher ─────────────────────────────
  // If the model did NOT call note_batch_add during the loop but the image + user
  // text indicates an inspiration, the kernel synthesises a tool call and executes
  // it after the loop completes. This ensures the user's creative idea is not lost
  // even when the model fails to invoke the tool on its own.
  if (
    finalResponse &&
    shouldForceImageInspirationSave(agent, content, userText) &&
    !usedToolNames.has('note_batch_add')
  ) {
    const toolCallId = `auto_note_${Date.now()}`
    const args = buildImageInspirationNoteArgs(agent, content, userText)
    const aiMsg = new AIMessage({
      content: '',
      tool_calls: [{ id: toolCallId, name: 'note_batch_add', args }],
    })
    storeRawMessage(agent.tenantId, agent.userId, sessionId, aiMsg)
    const toolResult = await toolRegistry.execute(
      'note_batch_add',
      args,
      allowedTools,
      {
        agentContext: {
          ...agentContext,
          chatId,
          channelId,
        },
        toolCallId,
        abortSignal: abortController.signal,
      },
      allowedMcps
    )
    const toolOutput = formatToolResultForModel('note_batch_add', toolResult)
    storeRawMessage(
      agent.tenantId,
      agent.userId,
      sessionId,
      new ToolMessage({ content: toolOutput, tool_call_id: toolCallId })
    )
  }

  runningSessions.delete(sessionId)
  processingMap.delete(loopKey)
  abortMap.delete(loopKey)
  abortControllerMap.delete(loopKey)
  eventBus.emit('claw:session:running', {
    agentId: agent.id,
    sessionId,
    running: false,
  })

  // ── 后处理（完全异步，不阻塞响应返回）────────────────────────────────────
  // 先立即返回 finalResponse，再在后台完成历史压缩与记忆刷新，
  // 避免压缩模型调用延迟用户侧响应，也避免占用 API 配额影响下一条请求。
  const hasUserContent = userText || content.type === 'image'
  if (finalResponse && hasUserContent) {
    const _finalResponse = finalResponse
    const _agentContext = agentContext
    ;(async () => {
      try {
        const userMsg = buildUserMessage(content)
        const assistantMsg =
          finalAssistantMessage ?? new AIMessage(_finalResponse)
        // human 消息已在 loop 前落库；此处只需落库最终 AI 回复
        storeRawMessage(agent.tenantId, agent.userId, sessionId, assistantMsg)

        let cached = loadSessionHistory(agent.id, sessionId)
        cached.push(userMsg)
        cached.push(assistantMsg)

        // 若接近 contextWindow 的 3/4，压缩历史
        cached = await compressSessionHistoryIfNeeded(
          cached,
          modelConfigs,
          agent,
          sessionId,
          logger
        )

        // Keep only the most recent N turns (each turn = 1 user + 1 assistant message)
        const maxEntries = CONVERSATION_HISTORY_TURNS * 2
        if (cached.length > maxEntries) {
          const toTrim = cached.slice(0, cached.length - maxEntries)
          // 仅当被淘汰消息足够多时才调用大模型摘要，避免每轮都触发
          if (toTrim.length >= MIN_TRIM_FOR_MEMORY_REFRESH) {
            refreshAgentMemory(agent, toTrim, _agentContext).catch(() => {})
          }
          cached.splice(0, cached.length - maxEntries)
        }
        saveSessionHistory(agent.id, sessionId, cached)
      } catch (e) {
        logger.warn({ e }, 'session post-processing failed')
      }
    })().catch(() => {})
  }

  return finalResponse
}

// ── Continuation event handler ────────────────────────────────────────────────
eventBus.on('claw:agent:continueRounds', async (evt) => {
  const key = `${evt.agentId}:${evt.chatId}`
  let pending = pendingRoundsMap.get(key)
  if (!pending && evt.sessionId) {
    pending = getPendingRoundsState(evt.sessionId)
  }
  if (!pending) {
    logger.warn(`[continueRounds] No pending state found for key=${key}`)
    return
  }
  pendingRoundsMap.delete(key)
  if (evt.sessionId) clawDb.clearAgentic(evt.sessionId)

  const {
    agent,
    chatId,
    channelId,
    taskId,
    appendMessages,
    modelConfigs,
    modelRef,
    maxToolRounds,
    allowedTools,
    allowedMcps,
    content,
    userText,
    sessionId: pendingSessionId,
  } = pending
  const toolDefs = toolRegistry.getDefinitionsWithMcp(allowedTools, allowedMcps)
  const agentLog = getAgentLogger(
    agent.roleName,
    agent.id,
    String(pendingSessionId)
  )
  const agentContext: AgentContext = {
    logger: agentLog,
    tenantId: agent.tenantId,
    userId: agent.userId,
    agentId: agent.id,
    taskId,
    sessionId: pendingSessionId,
  }

  agentLog.info(
    `[continueRounds] Resuming agentic loop: agent=${agent.title} chat=${chatId} prevMsgs=${appendMessages.length}`
  )

  let finalResponse = ''
  let finalAssistantMessage: BaseMessage | null = null
  let rounds = 0
  const abortController = new AbortController()
  processingMap.set(key, true)
  abortControllerMap.set(key, abortController)
  abortMap.delete(key)

  // Re-build the systemPrompt (it may have changed since last time)
  let systemPromptText = ''
  try {
    const soulFromDb =
      (await getSoul(agent.tenantId, agent.userId, agent.id).catch(() => '')) ||
      (await getSoul(agent.tenantId, agent.userId).catch(() => ''))
    const soul = soulFromDb || (agent.config.soul ?? '')
    const memory =
      (await getMemory(agent.tenantId, agent.userId, agent.id).catch(
        () => ''
      )) || (await getMemory(agent.tenantId, agent.userId).catch(() => ''))
    const user = await getUser(agent.tenantId, agent.userId).catch(() => '')
    const todayRow = getTodayMemory(agent.tenantId, agent.userId, agent.id)
    const dailyMemory = todayRow?.content ?? ''
    systemPromptText = await buildSystemPrompt(
      agent,
      soul,
      memory,
      user,
      dailyMemory,
      toolDefs,
      agent.config.capabilities.skills,
      userText
    )
  } catch (e) {
    agentLog.warn(`[continueRounds] Failed to build system prompt: ${e}`)
  }

  try {
    while (rounds < maxToolRounds) {
      if (abortMap.get(key)) {
        break
      }
      rounds++
      agentLog.debug(
        `[continueRounds] Round ${rounds} for ${agent.title} chat=${chatId}`
      )

      agentLog.info(`[round ${rounds}] model:start [continue]`)
      const result = await modelCall({
        tenantId: agent.tenantId,
        userId: agent.userId,
        biz: 'Session',
        bizId: String(pendingSessionId),
        modelConfigList: modelConfigs,
        systemPrompt: systemPromptText,
        appendMessages: [...appendMessages],
        tools: toolDefs.length > 0 ? toolDefs : undefined,
        temperature: modelRef.temperature ?? agent.config.model.temperature,
        maxRetry: modelConfigs.length,
        context: `agent:${agent.id}:continue`,
        onModelCallStart: (model) => {
          agentLog.info({ model }, `[round ${rounds}] model:call [continue]`)
        },
        onModelCallEnd: (model, status, duration, usage) => {
          agentLog.info(
            {
              model,
              status,
              duration,
              promptTokens: usage?.promptTokens,
              completionTokens: usage?.completionTokens,
              req: logJson(usage?.requestBody),
              res: logJson(usage?.responseBody),
            },
            `[round ${rounds}] model:done [continue]`
          )
        },
      })

      if (result.type === 'tools') {
        appendMessages.push(result.message)
        storeRawMessage(
          agent.tenantId,
          agent.userId,
          pendingSessionId,
          result.message
        )

        for (const tc of result.tools) {
          const argsPreview = jsonStringify(tc.args).slice(0, 300)
          agentLog.info(
            { tool: tc.name, args: argsPreview },
            `→ tool:start [continue]`
          )
          await eventBus.emit('claw:tool:start', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            params: tc.args as Record<string, unknown>,
            channelId,
          })

          const toolStartTs = Date.now()
          const toolResult = await toolRegistry.execute(
            tc.name,
            tc.args,
            allowedTools,
            {
              agentContext: {
                ...agentContext,
                chatId,
                channelId,
              },
              toolCallId: tc.id,
              abortSignal: abortController.signal,
            },
            allowedMcps
          )
          const durationMs = Date.now() - toolStartTs
          const toolOutput = formatToolResultForModel(tc.name, toolResult)
          agentLog.info(
            {
              tool: tc.name,
              success: toolResult.success,
              durationMs,
              output: toolOutput.slice(0, 300),
            },
            `← tool:end [continue]`
          )

          await eventBus.emit('claw:tool:end', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            success: toolResult.success,
            durationMs,
            result: toolOutput,
            channelId,
          })

          const toolMsg = new ToolMessage({
            content: toolOutput,
            tool_call_id: tc.id,
          })
          appendMessages.push(toolMsg)
          storeRawMessage(
            agent.tenantId,
            agent.userId,
            pendingSessionId,
            toolMsg
          )
        }
        continue
      }

      // No tool calls — final text response reached
      finalResponse =
        result.type === 'text'
          ? result.content || '(no response)'
          : '(no response)'
      finalAssistantMessage = result.type === 'text' ? result.message : null
      agentLog.info(
        { len: finalResponse.length, preview: finalResponse.slice(0, 200) },
        `[round ${rounds}] model:reply [continue]`
      )
      break
    }
  } catch (err) {
    processingMap.delete(key)
    abortMap.delete(key)
    abortControllerMap.delete(key)
    agentLog.error(
      { err },
      `[continueRounds] Loop failed for agent=${agent.title} chat=${chatId}`
    )
    const continueLang = await getUserLang(agent.tenantId, agent.userId)
    const isZhContinue = continueLang !== 'en-US'
    eventBus.emit('claw:message:outgoing', {
      agentId: agent.id,
      chatId,
      sessionId: agentContext.sessionId,
      content: clawMessage.text(
        `⚠️ ${isZhContinue ? '继续运行失败' : 'Continue failed'}：${err instanceof Error ? err.message : String(err)}`
      ),
      userId: agent.userId,
      isError: true,
      channelId,
      source: 'channel',
      agentContext,
    })
    return
  }

  if (abortMap.get(key)) {
    processingMap.delete(key)
    abortMap.delete(key)
    abortControllerMap.delete(key)
    const lang = await getUserLang(agent.tenantId, agent.userId)
    eventBus.emit('claw:message:outgoing', {
      agentId: agent.id,
      chatId,
      sessionId: agentContext.sessionId,
      content: clawMessage.text(
        lang === 'en-US' ? 'Task aborted by user' : '任务已被用户中止'
      ),
      userId: agent.userId,
      channelId,
      source: 'channel',
      agentContext,
    })
    return
  }

  if (rounds >= maxToolRounds && !finalResponse) {
    // Hit the limit again — save state and emit another pause event
    agentLog.warn(
      `[continueRounds] Max tool rounds reached again for ${agent.title} chat=${chatId}`
    )
    pendingRoundsMap.set(key, {
      agent,
      chatId,
      sessionId: pendingSessionId,
      channelId,
      taskId,
      appendMessages: [...appendMessages],
      modelConfigs,
      modelRef: { ...modelRef },
      maxToolRounds,
      allowedTools,
      allowedMcps,
      content,
      userText,
    })
    clawDb.upsertAgentic({
      tenantId: agent.tenantId,
      userId: agent.userId,
      sessionId: pendingSessionId,
      data: {
        pauseType: 'maxRounds',
        agentId: agent.id,
        chatId,
        channelId,
        messages: serializeMessages([...appendMessages]),
        modelConfigs,
        modelRef: { ...modelRef },
        maxToolRounds,
        allowedTools,
        allowedMcps,
        content,
        userText,
      },
    })
    eventBus.emit('claw:agent:maxRoundsReached', {
      agentId: agent.id,
      chatId,
      channelId,
      userId: agent.userId,
      sessionId: pendingSessionId,
    })
    processingMap.delete(key)
    abortMap.delete(key)
    abortControllerMap.delete(key)
    return
  }

  if (finalResponse) {
    const assistantMsg = finalAssistantMessage ?? new AIMessage(finalResponse)
    storeRawMessage(
      agent.tenantId,
      agent.userId,
      pendingSessionId,
      assistantMsg
    )
    // Update session cache so future turns have accurate conversation history
    const hasUserContent = userText || content.type === 'image'
    if (hasUserContent) {
      const userMsg = buildUserMessage(content)
      let cached = loadSessionHistory(agent.id, pendingSessionId)
      cached.push(userMsg)
      cached.push(assistantMsg)
      cached = await compressSessionHistoryIfNeeded(
        cached,
        modelConfigs,
        agent,
        pendingSessionId,
        agentLog
      )
      const maxEntries = CONVERSATION_HISTORY_TURNS * 2
      if (cached.length > maxEntries) {
        const toTrim = cached.slice(0, cached.length - maxEntries)
        // 仅当被淘汰消息足够多时才调用大模型摘要，避免每轮都触发
        if (toTrim.length >= MIN_TRIM_FOR_MEMORY_REFRESH) {
          refreshAgentMemory(agent, toTrim, agentContext).catch(() => {})
        }
        cached.splice(0, cached.length - maxEntries)
      }
      saveSessionHistory(agent.id, pendingSessionId, cached)
    }

    eventBus.emit('claw:message:outgoing', {
      agentId: agent.id,
      chatId,
      sessionId: pendingSessionId,
      content: clawMessage.text(finalResponse),
      userId: agent.userId,
      channelId,
      source: 'channel',
      agentContext,
    })
  }
  processingMap.delete(key)
  abortMap.delete(key)
  abortControllerMap.delete(key)
})

/**
 * Resume an agentic loop that was paused by the `asks` tool.
 *
 * Injects the user's answer as a new HumanMessage, then continues the loop
 * from the point where `asks` interrupted it.  Returns the final assistant
 * text or a paused control result if the agent invokes `asks` again.
 *
 * @param pending      - Frozen loop state saved by the asks sentinel handler
 * @param userReply    - The user's answer to the asks question (from task.status_remark)
 * @param agentContext - Execution context for this resumed turn
 */
export async function resumeFromAsks(
  pending: PendingAsksState,
  userReply: string,
  agentContext: AgentContext
): Promise<AgentLoopResult> {
  const {
    agent,
    chatId,
    channelId,
    appendMessages: savedMessages,
    modelConfigs,
    modelRef,
    maxToolRounds,
    allowedTools,
    allowedMcps,
    sessionId: pendingSessionId,
  } = pending

  const taskId = agentContext.taskId
  const agentLog = agentContext.logger
  const loopKey = `${agent.id}:${chatId}`
  const abortController = new AbortController()
  processingMap.set(loopKey, true)
  abortControllerMap.set(loopKey, abortController)
  abortMap.delete(loopKey)

  agentLog.info(
    `[resumeFromAsks] Resuming after user reply: agent=${agent.title} chat=${chatId} taskId=${taskId}`
  )

  // Append the user's answer to the saved message chain
  const appendMessages: BaseMessage[] = [
    ...savedMessages,
    new HumanMessage(userReply || 'Continue.'),
  ]
  storeRawMessage(
    agent.tenantId,
    agent.userId,
    pendingSessionId,
    appendMessages[appendMessages.length - 1]!
  )

  // Carry forward stage items from the paused turn

  const toolDefs = toolRegistry.getDefinitionsWithMcp(allowedTools, allowedMcps)

  // Re-build the system prompt (may have changed while waiting for user input)
  let systemPromptText = ''
  try {
    const soulFromDb =
      (await getSoul(agent.tenantId, agent.userId, agent.id).catch(() => '')) ||
      (await getSoul(agent.tenantId, agent.userId).catch(() => ''))
    const soul = soulFromDb || (agent.config.soul ?? '')
    const memory =
      (await getMemory(agent.tenantId, agent.userId, agent.id).catch(
        () => ''
      )) || (await getMemory(agent.tenantId, agent.userId).catch(() => ''))
    const user = await getUser(agent.tenantId, agent.userId).catch(() => '')
    const todayRow = getTodayMemory(agent.tenantId, agent.userId, agent.id)
    const dailyMemory = todayRow?.content ?? ''
    systemPromptText = await buildSystemPrompt(
      agent,
      soul,
      memory,
      user,
      dailyMemory,
      toolDefs,
      agent.config.capabilities.skills,
      userReply
    )
  } catch (e) {
    agentLog.warn(`[resumeFromAsks] Failed to build system prompt: ${e}`)
  }

  let finalResponse = ''
  let finalAssistantMessage: BaseMessage | null = null
  let rounds = 0

  try {
    while (rounds < maxToolRounds) {
      if (abortMap.get(loopKey)) {
        break
      }
      rounds++
      agentLog.debug(
        `[resumeFromAsks] Round ${rounds} for ${agent.title} chat=${chatId}`
      )

      agentLog.info(`[round ${rounds}] model:start [resumeFromAsks]`)
      const result = await modelCall({
        tenantId: agent.tenantId,
        userId: agent.userId,
        biz: 'Session',
        bizId: String(pendingSessionId),
        modelConfigList: modelConfigs,
        systemPrompt: systemPromptText,
        appendMessages: [...appendMessages],
        tools: toolDefs.length > 0 ? toolDefs : undefined,
        temperature: modelRef.temperature ?? agent.config.model.temperature,
        maxRetry: modelConfigs.length,
        context: `agent:${agent.id}:resumeFromAsks`,
        onModelCallStart: (model) => {
          agentLog.info(
            { model },
            `[round ${rounds}] model:call [resumeFromAsks]`
          )
        },
        onModelCallEnd: (model, status, duration, usage) => {
          agentLog.info(
            {
              model,
              status,
              duration,
              promptTokens: usage?.promptTokens,
              completionTokens: usage?.completionTokens,
              req: logJson(usage?.requestBody),
              res: logJson(usage?.responseBody),
            },
            `[round ${rounds}] model:done [resumeFromAsks]`
          )
        },
      })

      if (result.type === 'tools') {
        appendMessages.push(result.message)
        storeRawMessage(
          agent.tenantId,
          agent.userId,
          pendingSessionId,
          result.message
        )

        for (const tc of result.tools) {
          const argsPreview = jsonStringify(tc.args).slice(0, 300)
          agentLog.info(
            { tool: tc.name, args: argsPreview },
            `→ tool:start [resumeFromAsks]`
          )
          await eventBus.emit('claw:tool:start', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            params: tc.args as Record<string, unknown>,
            channelId,
          })

          const toolStartTs = Date.now()
          const toolResult = await toolRegistry.execute(
            tc.name,
            tc.args,
            allowedTools,
            {
              agentContext: {
                ...agentContext,
                chatId,
                channelId,
              },
              toolCallId: tc.id,
              abortSignal: abortController.signal,
            },
            allowedMcps
          )
          const durationMs = Date.now() - toolStartTs
          const toolOutput = formatToolResultForModel(tc.name, toolResult)
          agentLog.info(
            {
              tool: tc.name,
              success: toolResult.success,
              durationMs,
              output: toolOutput.slice(0, 300),
            },
            `← tool:end [resumeFromAsks]`
          )

          await eventBus.emit('claw:tool:end', {
            agentId: agent.id,
            chatId,
            sessionId: agentContext.sessionId,
            toolName: tc.name,
            toolCallId: tc.id,
            success: toolResult.success,
            durationMs,
            result: toolOutput,
            channelId,
          })

          const toolMsg = new ToolMessage({
            content: toolOutput,
            tool_call_id: tc.id,
          })
          appendMessages.push(toolMsg)
          storeRawMessage(
            agent.tenantId,
            agent.userId,
            pendingSessionId,
            toolMsg
          )

          // If a tool paused execution again, save state and return a structured pause.
          if (toolResult.control?.type === 'pause' && taskId) {
            agentLog.info(
              { taskId },
              '[resumeFromAsks] nested asks — saving state again'
            )
            clawDb.upsertAgentic({
              tenantId: agent.tenantId,
              userId: agent.userId,
              sessionId: pendingSessionId,
              data: {
                agentId: agent.id,
                chatId,
                channelId,
                messages: serializeMessages([...appendMessages]),
                modelConfigs,
                modelRef,
                maxToolRounds,
                allowedTools,
                allowedMcps,
                content: pending.content,
                userText: pending.userText,
                pauseType: 'asks',
              },
            })
            processingMap.delete(loopKey)
            abortMap.delete(loopKey)
            abortControllerMap.delete(loopKey)
            return AgentLoopControls.asks
          }
        }
        continue
      }

      finalResponse =
        result.type === 'text'
          ? result.content || '(no response)'
          : '(no response)'
      finalAssistantMessage = result.type === 'text' ? result.message : null
      agentLog.info(
        {
          len: finalResponse.length,
          preview: finalResponse.slice(0, 200),
        },
        `[round ${rounds}] model:reply [resumeFromAsks]`
      )
      break
    }
  } catch (err) {
    processingMap.delete(loopKey)
    abortMap.delete(loopKey)
    abortControllerMap.delete(loopKey)
    agentLog.error(
      { err },
      `[resumeFromAsks] Loop failed for agent=${agent.title} chat=${chatId}`
    )
    throw err
  }

  if (abortMap.get(loopKey)) {
    processingMap.delete(loopKey)
    abortMap.delete(loopKey)
    abortControllerMap.delete(loopKey)
    return AgentLoopControls.aborted
  }

  if (rounds >= maxToolRounds && !finalResponse) {
    clawDb.upsertAgentic({
      tenantId: agent.tenantId,
      userId: agent.userId,
      sessionId: pendingSessionId,
      data: {
        pauseType: 'maxRounds',
        agentId: agent.id,
        chatId,
        channelId,
        messages: serializeMessages([...appendMessages]),
        modelConfigs,
        modelRef: { ...modelRef },
        maxToolRounds,
        allowedTools,
        allowedMcps,
        content: pending.content,
        userText: pending.userText,
      },
    })
    eventBus.emit('claw:agent:maxRoundsReached', {
      agentId: agent.id,
      chatId,
      channelId,
      userId: agent.userId,
      sessionId: pendingSessionId,
    })
    processingMap.delete(loopKey)
    abortMap.delete(loopKey)
    abortControllerMap.delete(loopKey)
    return AgentLoopControls.maxRounds
  }

  if (finalResponse) {
    const assistantMsg = finalAssistantMessage ?? new AIMessage(finalResponse)
    storeRawMessage(
      agent.tenantId,
      agent.userId,
      pendingSessionId,
      assistantMsg
    )
  }
  processingMap.delete(loopKey)
  abortMap.delete(loopKey)
  abortControllerMap.delete(loopKey)

  return finalResponse
}
