import { resolveAgentModelListByRef } from '../../../backend/src/model/model/index.js'
import type { Agent, ModelRef, ModelSlots } from '../types/index.js'

function asModelRef(
  value: ModelRef | string | Partial<ModelRef> | undefined
): ModelRef {
  if (!value) return { name: 'default' }
  if (typeof value === 'string') return { name: value }
  return {
    name: value.name ?? 'default',
    ...(typeof value.temperature === 'number'
      ? { temperature: value.temperature }
      : {}),
    ...(typeof value.maxTokens === 'number'
      ? { maxTokens: value.maxTokens }
      : {}),
    ...(typeof value.systemPrompt === 'string'
      ? { systemPrompt: value.systemPrompt }
      : {}),
  }
}

export async function resolveWorkflowNodeModel(input: {
  agent: Agent
  slot?: string
  workflowModels?: ModelSlots
  modelOverrides?: Record<string, Partial<ModelRef>>
}): Promise<{
  modelRef: ModelRef
  modelConfigs: Awaited<
    ReturnType<typeof resolveAgentModelListByRef>
  >['modelConfigs']
}> {
  const slot = input.slot || 'default'
  const base = asModelRef(input.workflowModels?.[slot])
  const override = input.modelOverrides?.[slot]
  const merged: ModelRef = {
    ...base,
    ...(override ?? {}),
    name: override?.name ?? base.name ?? 'default',
  }
  const agentForResolve = {
    ...input.agent,
    config: {
      ...input.agent.config,
      models: {
        [slot]: merged,
        default: merged,
      },
    },
  }
  return resolveAgentModelListByRef(agentForResolve, slot)
}
