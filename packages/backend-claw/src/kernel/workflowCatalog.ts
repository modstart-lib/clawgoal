import { agentManager } from '../agent/index.js'
import type {
  Agent,
  AgentWorkflowDefinition,
  ModelSlots,
} from '../types/index.js'
import { buildWorkflowData } from './workflowBuilder.js'
import { inputSchemaForAgentWorkflow } from './workflowInputSchema.js'

export interface ClawWorkflowRecord {
  id?: number
  name: string
  title: string
  description: string
  source: 'builtin' | 'user' | 'system'
  kind: 'agentWorkflow' | 'userWorkflow'
  roleName?: string
  roleWorkflowKey?: string
  readonly: boolean
  callable: boolean
  continuationOnly: boolean
  outputSchema: unknown[]
  agentIds: number[]
  enable: boolean
  models: ModelSlots
  data: unknown
  hookEnable?: boolean
  hookToken?: string
  createdAt?: string
  updatedAt?: string
}

function titleForWorkflow(agent: Agent, key: string): string {
  if (agent.roleName === 'programer' && key === 'coder') return '程序员 / 编码'
  if (agent.roleName === 'programer' && key === 'merger')
    return '程序员 / 审核合并'
  return `${agent.title} / ${key}`
}

function buildBuiltinWorkflow(
  agent: Agent,
  key: string,
  workflow: AgentWorkflowDefinition
): ClawWorkflowRecord {
  const workflowName = `${agent.roleName}.${key}`
  const continuationOnly = agent.roleName === 'programer' && key === 'merger'
  const startInputFields = inputSchemaForAgentWorkflow(agent, key, workflow)
  const data = buildWorkflowData(workflow.graph, {
    startInputFields,
  })
  return {
    name: workflowName,
    title: titleForWorkflow(agent, key),
    description: workflow.description ?? '',
    source: 'builtin',
    kind: 'agentWorkflow',
    roleName: agent.roleName,
    roleWorkflowKey: key,
    readonly: true,
    callable: !continuationOnly,
    continuationOnly,
    outputSchema: [],
    agentIds: [agent.id],
    enable: true,
    models: workflow.models ?? {},
    data,
  }
}

export function listWorkflowCatalog(options?: {
  agentId?: number
  callableOnly?: boolean
}): ClawWorkflowRecord[] {
  const agents = options?.agentId
    ? agentManager.listAll().filter((agent) => agent.id === options.agentId)
    : agentManager.listAll()

  const records: ClawWorkflowRecord[] = []
  for (const agent of agents) {
    for (const [key, workflow] of Object.entries(agent.config.agents ?? {})) {
      const record = buildBuiltinWorkflow(agent, key, workflow)
      if (options?.callableOnly) {
        if (!record.callable || record.continuationOnly || !record.enable)
          continue
      }
      records.push(record)
    }
  }
  return records
}

export function findWorkflowByName(
  name: string,
  agentId?: number
): ClawWorkflowRecord | undefined {
  return listWorkflowCatalog({ agentId }).find((record) => record.name === name)
}
