/**
 * workflowBuilder — converts a declarative role workflow definition (from YAML)
 * into a standard WorkflowData object that can be executed by the workflow runner.
 *
 * YAML node type → WorkflowData node type mapping:
 *   model    → AgentModel
 *   router   → Router
 *   asks     → Asks
 *   tool     → AgentTool
 *   subgraph → AgentSubgraph
 *
 * YAML edge → WorkflowEdge mapping:
 *   Simple edge  { from, to }           → single WorkflowEdge
 *   Conditional  { from, branches: [...] }:
 *     Each branch → a WorkflowEdge with sourceAnchorId = branch.equals ?? 'default'
 *   Target '__end__' is omitted (engine naturally stops when no outgoing edge exists)
 */

import type {
  WorkflowData,
  WorkflowEdge,
  WorkflowNode,
} from '../../../backend/src/workflow/type.js'
import type {
  RoleWorkflowDefinitionData,
  RoleWorkflowNode,
} from '../types/index.js'

interface BuildWorkflowDataOptions {
  startInputFields?: Array<Record<string, any>>
}

function nodeTypeMap(yamlType: RoleWorkflowNode['type']): string {
  switch (yamlType) {
    case 'model':
      return 'AgentModel'
    case 'router':
      return 'Router'
    case 'context_router':
      return 'ContextRouter'
    case 'asks':
      return 'Asks'
    case 'tool':
      return 'AgentTool'
    case 'subgraph':
      return 'AgentSubgraph'
    case 'code':
      return 'AgentCode'
    case 'promptText':
      return 'PromptText'
    default:
      return 'AgentModel'
  }
}

/**
 * Build the output anchor list for a node.
 * Router nodes and Code nodes get one anchor per branch; all other nodes get a single 'output' anchor.
 */
function buildOutputAnchors(
  yamlNode: RoleWorkflowNode,
  graph: RoleWorkflowDefinitionData
): string[] {
  if (
    yamlNode.type !== 'router' &&
    yamlNode.type !== 'context_router' &&
    yamlNode.type !== 'asks' &&
    yamlNode.type !== 'code'
  )
    return ['out']
  if (yamlNode.type === 'asks') {
    const ids = new Set<string>()
    if (yamlNode.options?.length) {
      for (const item of yamlNode.options) ids.add(item.id)
    }
    const outgoingEdge = graph.edges.find(
      (e) => e.from === yamlNode.name && e.condition !== undefined
    )
    for (const branch of outgoingEdge?.branches ?? []) {
      ids.add(branch.equals ?? 'default')
    }
    return ids.size > 0 ? [...ids] : ['out']
  }
  const outgoingEdge = graph.edges.find(
    (e) => e.from === yamlNode.name && e.condition !== undefined
  )
  if (!outgoingEdge?.branches) return ['out']
  return outgoingEdge.branches.map((b) => b.equals ?? 'default')
}

function buildRouterBranches(
  yamlNode: RoleWorkflowNode,
  graph: RoleWorkflowDefinitionData
): Array<{ name: string; description?: string }> | undefined {
  if (yamlNode.type !== 'router') return undefined
  if (yamlNode.branches?.length) return yamlNode.branches
  const outgoingEdge = graph.edges.find(
    (e) => e.from === yamlNode.name && e.condition !== undefined
  )
  if (!outgoingEdge?.branches?.length) return undefined
  return outgoingEdge.branches.map((branch) => ({
    name: branch.equals ?? 'default',
    description: branch.equals ?? 'default',
  }))
}

function cloneStartField(field: Record<string, any>): Record<string, any> {
  return {
    ...field,
    value:
      field.value !== undefined
        ? field.value
        : field.defaultValue !== undefined
          ? field.defaultValue
          : undefined,
  }
}

/** Convert YAML RoleWorkflowDefinitionData to standard WorkflowData */
export function buildWorkflowData(
  graph: RoleWorkflowDefinitionData,
  options: BuildWorkflowDataOptions = {}
): WorkflowData {
  const nodes: WorkflowNode[] = []
  const edges: WorkflowEdge[] = []
  let edgeSeq = 0

  const nextEdgeId = () => `e${++edgeSeq}`

  const startInputFields = (options.startInputFields ?? []).map(cloneStartField)
  const startOutputFields = startInputFields.map((field) => ({ ...field }))
  const startNodeId = 'start'
  nodes.push({
    id: startNodeId,
    type: 'Start',
    x: 0,
    y: 0,
    properties: {
      width: 220,
      height: 80,
      title: 'Start',
      icon: '',
      status: 'idle',
      inputs: [],
      outputs: [{ id: 'out', type: 'right' }],
      inputFields: startInputFields as any,
      outputFields: startOutputFields as any,
      data: {
        inputFields: startInputFields.map((field) => ({ ...field })),
      },
    },
  })

  edges.push({
    id: nextEdgeId(),
    type: 'default-edge',
    sourceNodeId: startNodeId,
    targetNodeId: graph.entryPoint,
    sourceAnchorId: 'out',
    targetAnchorId: 'in',
  })

  // Convert YAML nodes
  for (const yamlNode of graph.nodes) {
    const outputAnchorIds = buildOutputAnchors(yamlNode, graph)
    const wNode: WorkflowNode = {
      id: yamlNode.name,
      type: nodeTypeMap(yamlNode.type),
      x: 0,
      y: 0,
      properties: {
        width: 0,
        height: 0,
        title: yamlNode.name,
        icon: '',
        status: 'idle',
        inputs: [{ id: 'in', type: 'left' }],
        outputs: outputAnchorIds.map((id) => ({ id, type: 'right' })),
        inputFields: [],
        outputFields: [],
        data: {
          modelSlot: yamlNode.modelSlot,
          useTools: yamlNode.useTools,
          systemPromptExtra: yamlNode.systemPromptExtra,
          toolName: yamlNode.toolName,
          input: yamlNode.input,
          subgraphRole: yamlNode.subgraphRole,
          contextKey: yamlNode.contextKey,
          whenSet: yamlNode.whenSet,
          whenNotSet: yamlNode.whenNotSet,
          outputPattern: yamlNode.outputPattern,
          outputContextValue: yamlNode.outputContextValue,
          allowTools: yamlNode.allowTools,
          branches: buildRouterBranches(yamlNode, graph),
          question: yamlNode.question,
          options: yamlNode.options,
          codeTitle: yamlNode.codeTitle,
          codeWorkflow: yamlNode.codeWorkflow,
          codeFn: yamlNode.codeFn,
          code: yamlNode.code,
          codeFile: yamlNode.codeFile,
          promptText: yamlNode.promptText,
        },
      },
    }
    nodes.push(wNode)
  }

  // Convert YAML edges
  for (const yamlEdge of graph.edges) {
    if (yamlEdge.to) {
      // Simple edge
      if (yamlEdge.to === '__end__') continue
      const simpleEdge: WorkflowEdge = {
        id: nextEdgeId(),
        type: 'default-edge',
        sourceNodeId: yamlEdge.from,
        targetNodeId: yamlEdge.to,
        sourceAnchorId: 'out',
        targetAnchorId: 'in',
      }
      edges.push(simpleEdge)
    } else if (yamlEdge.branches) {
      // Conditional edge — one WorkflowEdge per branch
      for (const branch of yamlEdge.branches) {
        if (branch.next === '__end__') continue
        const anchorId = branch.equals ?? 'default'
        const wEdge: WorkflowEdge = {
          id: nextEdgeId(),
          type: 'default-edge',
          sourceNodeId: yamlEdge.from,
          targetNodeId: branch.next,
          sourceAnchorId: anchorId,
          targetAnchorId: 'in',
        }
        edges.push(wEdge)
      }
    }
  }

  return {
    status: 'idle',
    nodes,
    edges,
    viewPositionX: 0,
    viewPositionY: 0,
    viewScale: 1,
  }
}
