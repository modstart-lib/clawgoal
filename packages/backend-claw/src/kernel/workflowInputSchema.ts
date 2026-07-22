import type { Agent, AgentWorkflowDefinition } from '../types/index.js'

export interface WorkflowInputField {
  name: string
  title: string
  dataType: 'string' | 'object' | 'array' | 'boolean'
  widget: string
  required?: boolean
  description?: string
  defaultValue?: unknown
  defaultFromAgentParam?: string | string[]
  options?: string[]
  agentFill?: boolean
}

export function extractUserWorkflowInputSchema(
  data: unknown
): WorkflowInputField[] {
  if (!data || typeof data !== 'object') return []
  const nodes = Array.isArray((data as any).nodes) ? (data as any).nodes : []
  const start = nodes.find((node: any) => node?.type === 'Start')
  if (!start) return []
  const properties = start.properties ?? {}
  const propertyFields = Array.isArray(properties.inputFields)
    ? properties.inputFields
    : []
  const dataFields = Array.isArray(properties.data?.inputFields)
    ? properties.data.inputFields
    : []
  const fields = propertyFields.length > 0 ? propertyFields : dataFields
  return fields
    .filter((field: any) => String(field?.name ?? '').trim())
    .map((field: any) => {
      const normalized: WorkflowInputField = {
        ...field,
        name: String(field.name).trim(),
        title: String(field.title || field.name).trim(),
        dataType: field.dataType || 'string',
        widget: field.widget || 'input',
      }
      if (normalized.defaultValue === undefined && field.value !== undefined) {
        normalized.defaultValue = field.value
      }
      if (
        normalized.options === undefined &&
        field.selectOptions !== undefined
      ) {
        normalized.options = field.selectOptions
      }
      return normalized
    })
}

function readAgentParamDefault(
  agent: Agent,
  field: WorkflowInputField
): unknown {
  const keys = Array.isArray(field.defaultFromAgentParam)
    ? field.defaultFromAgentParam
    : field.defaultFromAgentParam
      ? [field.defaultFromAgentParam]
      : []
  for (const key of keys) {
    const value = agent.param?.[key]
    if (value !== undefined && value !== '') return value
  }
  return undefined
}

function normalizeWorkflowInputField(
  agent: Agent,
  raw: WorkflowInputField
): WorkflowInputField {
  const field: WorkflowInputField = {
    ...raw,
    name: String(raw.name).trim(),
    title: String(raw.title || raw.name).trim(),
    dataType: raw.dataType || 'string',
    widget: raw.widget || 'input',
  }
  delete field.defaultFromAgentParam
  const paramDefault = readAgentParamDefault(agent, raw)
  if (paramDefault !== undefined) {
    field.defaultValue = paramDefault
  } else if (raw.defaultValue !== undefined) {
    field.defaultValue = raw.defaultValue
  }
  return field
}

export function inputSchemaForAgentWorkflow(
  agent: Agent,
  _key: string,
  workflow?: AgentWorkflowDefinition
): WorkflowInputField[] {
  if (workflow?.inputFields?.length) {
    return workflow.inputFields.map((field) =>
      normalizeWorkflowInputField(agent, field)
    )
  }
  return [
    {
      name: 'prompt',
      title: '提示词',
      dataType: 'string',
      widget: 'modelPromptEditor',
      required: false,
      description: '由智能体根据当前任务填充的执行提示词',
      defaultValue: '',
      agentFill: true,
    },
  ]
}
