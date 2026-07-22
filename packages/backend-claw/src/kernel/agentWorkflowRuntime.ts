import type { AgentContext } from '../../../backend/src/model/types.js'
import type { Agent } from '../types/index.js'
import { getClawWorkflowStore } from '../storage/workflowStore.js'
import { listWorkflowCatalog } from './workflowCatalog.js'
import { extractUserWorkflowInputSchema } from './workflowInputSchema.js'

export function setWorkflowDataNodeStatus(input: {
  workflowData: any
  nodeId: string
  status: string
  statusMsg?: string
  runInputs?: unknown
  runOutputs?: unknown
  runData?: Record<string, unknown>
}) {
  const node = input.workflowData.nodes?.find(
    (item: any) => item.id === input.nodeId
  )
  if (!node) return
  node.properties = node.properties ?? {}
  node.properties.status = input.status
  node.properties.statusMsg = input.statusMsg ?? ''
  if (input.runInputs !== undefined) node.properties.runInputs = input.runInputs
  if (input.runOutputs !== undefined)
    node.properties.runOutputs = input.runOutputs
  if (input.runData !== undefined) {
    node.properties.runData = {
      ...(node.properties.runData ?? {}),
      ...input.runData,
    }
  }
}

export function getRuntimeWorkflowInputs(
  agentContext: AgentContext
): Record<string, unknown> {
  const runtimeContext = agentContext as AgentContext & {
    workflowInputs?: unknown
  }
  return runtimeContext.workflowInputs &&
    typeof runtimeContext.workflowInputs === 'object'
    ? (runtimeContext.workflowInputs as Record<string, unknown>)
    : {}
}

export function mergeAgentWorkflowRuntimeInputs(input: {
  agent: Agent
  workflowName: string
  requestInputs?: Record<string, unknown>
}): Record<string, unknown> {
  const requestInputs = input.requestInputs ?? {}
  const fullWorkflowName = `${input.agent.roleName}.${input.workflowName}`
  const setting = getClawWorkflowStore().agentWorkflowSetting.get(
    Number(input.agent.tenantId),
    Number(input.agent.userId),
    Number(input.agent.id),
    fullWorkflowName
  )
  if (!setting || !setting.enable) return requestInputs

  const presetInputs =
    setting.presetInputs && typeof setting.presetInputs === 'object'
      ? setting.presetInputs
      : {}
  const workflow = listWorkflowCatalog({
    agentId: Number(input.agent.id),
  }).find((item) => item.name === fullWorkflowName)
  const workflowInputSchema = workflow
    ? extractUserWorkflowInputSchema(workflow.data)
    : []
  const agentFillInputs = new Set([
    ...(setting.agentFillInputs ?? []),
    ...workflowInputSchema
      .filter((field) => field.agentFill === true)
      .map((field) => field.name),
  ])
  const merged = { ...presetInputs }
  for (const key of agentFillInputs) {
    if (Object.prototype.hasOwnProperty.call(requestInputs, key)) {
      merged[key] = requestInputs[key]
    }
  }
  return merged
}

/** 将工作流实际入参写入 Start 节点，供执行记录完整回放。 */
export function applyAgentWorkflowInputsToStartNode(
  workflowData: { nodes?: Array<{ type?: string; properties?: any }> },
  inputs: Record<string, unknown>
): void {
  const start = workflowData.nodes?.find((node) => node.type === 'Start')
  if (!start) return
  start.properties = start.properties ?? {}
  const fields = Array.isArray(start.properties.inputFields)
    ? start.properties.inputFields
    : []
  for (const field of fields) {
    if (field?.name && Object.hasOwn(inputs, field.name)) {
      field.value = inputs[field.name]
    }
  }
  start.properties.runInputs = fields.reduce(
    (result: Record<string, unknown>, field: any) => {
      const value = field?.value ?? field?.defaultValue
      if (field?.name && value !== undefined) result[field.name] = value
      return result
    },
    {}
  )
}
