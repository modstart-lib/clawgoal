import { HumanMessage } from '@langchain/core/messages'
import { getModelConfigList } from '../../../backend/src/utils/setting.js'
import { getUserLang } from '../../../backend/src/locale/index.js'
import { modelCall } from '../../../backend/src/model/model/index.js'
import { buildSystemInfoPrompt } from '../../../backend/src/utils/env.js'
import {
  safeJsonParse,
  jsonStringify,
} from '../../../backend/src/utils/json.js'
import { getSetting, setSetting } from '../../../backend/src/utils/setting.js'
import type { Agent, ModelRef } from '../types/index.js'

const ROUTER_SETTING_KEY = 'claw_platform_router'

export interface PlatformRouterConfig {
  model: ModelRef
  workflowIntentPrompt: string
  branchPrompt: string
}

export const DEFAULT_PLATFORM_ROUTER: PlatformRouterConfig = {
  model: {
    name: 'default',
    temperature: 0,
    maxTokens: 32,
  },
  workflowIntentPrompt:
    '根据用户消息选择最合适的 workflow name；如果都不适合，输出 chat。',
  branchPrompt: '根据上下文选择最合适的分支名。',
}

function normalizeRouterConfig(raw: unknown): PlatformRouterConfig {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const rawModel =
    obj.model && typeof obj.model === 'object'
      ? (obj.model as Record<string, unknown>)
      : {}
  const rawName = rawModel.name
  const modelName =
    typeof rawName === 'string'
      ? rawName
      : Array.isArray(rawName)
        ? rawName.map(String)
        : DEFAULT_PLATFORM_ROUTER.model.name
  const model: ModelRef = { name: modelName }
  if (typeof rawModel.temperature === 'number')
    model.temperature = rawModel.temperature
  if (typeof rawModel.maxTokens === 'number')
    model.maxTokens = rawModel.maxTokens
  return {
    model,
    workflowIntentPrompt:
      typeof obj.workflowIntentPrompt === 'string' &&
      obj.workflowIntentPrompt.trim()
        ? obj.workflowIntentPrompt
        : DEFAULT_PLATFORM_ROUTER.workflowIntentPrompt,
    branchPrompt:
      typeof obj.branchPrompt === 'string' && obj.branchPrompt.trim()
        ? obj.branchPrompt
        : DEFAULT_PLATFORM_ROUTER.branchPrompt,
  }
}

export async function getPlatformRouterConfig(): Promise<PlatformRouterConfig> {
  const raw = await getSetting(ROUTER_SETTING_KEY, '')
  if (!raw) return DEFAULT_PLATFORM_ROUTER
  return normalizeRouterConfig(
    safeJsonParse(raw, DEFAULT_PLATFORM_ROUTER, 'claw.platformRouter')
  )
}

export async function setPlatformRouterConfig(
  config: Partial<PlatformRouterConfig>
): Promise<PlatformRouterConfig> {
  const current = await getPlatformRouterConfig()
  const next = normalizeRouterConfig({
    ...current,
    ...config,
    model: { ...current.model, ...(config.model ?? {}) },
  })
  await setSetting(ROUTER_SETTING_KEY, jsonStringify(next))
  return next
}

async function resolveRouterModel(agent: Agent): Promise<{
  modelRef: ModelRef
  modelConfigs: Awaited<ReturnType<typeof getModelConfigList>>
}> {
  const config = await getPlatformRouterConfig()
  const nameOrNames = config.model.name ?? 'default'
  const names = Array.isArray(nameOrNames) ? nameOrNames : [nameOrNames]
  const modelConfigs: Awaited<ReturnType<typeof getModelConfigList>> = []
  for (const name of names) {
    const configs = await getModelConfigList(agent.userId, agent.tenantId, name)
    modelConfigs.push(...configs)
  }
  if (modelConfigs.length === 0) {
    modelConfigs.push(
      ...(await getModelConfigList(agent.userId, agent.tenantId, 'default'))
    )
  }
  return { modelRef: config.model, modelConfigs }
}

export async function routeWithPlatformRouter(input: {
  agent: Agent
  bizId: string
  prompt: string
  userMessage: string
  validKeys: string[]
}): Promise<string> {
  const { modelRef, modelConfigs } = await resolveRouterModel(input.agent)
  const language = await getUserLang(input.agent.tenantId, input.agent.userId)
  const systemPrompt =
    `${input.prompt}\n\n` +
    `Valid output values: ${input.validKeys.join(', ')}\n` +
    'Output exactly one value from the valid output values. Output nothing else.' +
    `\n\n${buildSystemInfoPrompt(new Date(), language)}`
  const result = await modelCall({
    tenantId: input.agent.tenantId,
    userId: input.agent.userId,
    biz: 'Session',
    bizId: input.bizId,
    modelConfigList: modelConfigs,
    systemPrompt,
    appendMessages: [new HumanMessage(input.userMessage)],
    tools: undefined,
    temperature: modelRef.temperature ?? 0,
    maxRetry: modelConfigs.length,
  })
  return (result.type === 'text' ? result.content : '').trim().toLowerCase()
}

export async function routeWorkflowIntent(input: {
  agent: Agent
  bizId: string
  userMessage: string
  workflows: Array<{ name: string; description?: string }>
}): Promise<string> {
  const config = await getPlatformRouterConfig()
  const workflowList = input.workflows
    .map((item) =>
      item.description
        ? `- ${item.name}: ${item.description}`
        : `- ${item.name}`
    )
    .join('\n')
  const validKeys = [...input.workflows.map((item) => item.name), 'chat']
  const prompt =
    `${config.workflowIntentPrompt}\n\n` +
    `Available workflows:\n${workflowList || '- chat'}`
  return routeWithPlatformRouter({
    agent: input.agent,
    bizId: input.bizId,
    prompt,
    userMessage: input.userMessage,
    validKeys,
  })
}

export async function routeWorkflowBranch(input: {
  agent: Agent
  bizId: string
  userMessage: string
  branches: Array<{ name: string; description?: string }>
}): Promise<string> {
  const branchNames = new Set(input.branches.map((item) => item.name))
  if (
    branchNames.has('approved') &&
    branchNames.has('rejected') &&
    branchNames.has('cancelled')
  ) {
    const text = input.userMessage.toLowerCase()
    if (
      text.includes('取消') ||
      text.includes('放弃') ||
      text.includes('不需要合并') ||
      text.includes('不要合并') ||
      text.includes('cancel') ||
      text.includes('abort')
    ) {
      return 'cancelled'
    }
    if (
      text.includes('拒绝') ||
      text.includes('不通过') ||
      text.includes('退回') ||
      text.includes('重新提交') ||
      text.includes('reject') ||
      text.includes('change request')
    ) {
      return 'rejected'
    }
    if (
      text.includes('通过') ||
      text.includes('批准') ||
      text.includes('同意') ||
      text.includes('合并') ||
      text.includes('approve') ||
      text.includes('merge')
    ) {
      return 'approved'
    }
  }
  const config = await getPlatformRouterConfig()
  const branchList = input.branches
    .map((item) =>
      item.description
        ? `- ${item.name}: ${item.description}`
        : `- ${item.name}`
    )
    .join('\n')
  const prompt = `${config.branchPrompt}\n\nAvailable branches:\n${branchList}`
  return routeWithPlatformRouter({
    agent: input.agent,
    bizId: input.bizId,
    prompt,
    userMessage: input.userMessage,
    validKeys: input.branches.map((item) => item.name),
  })
}
