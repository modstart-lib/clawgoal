<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import WorkflowEditor from '@/components/workflow/editor/WorkflowEditor.vue'
import '../../Workflow/setup'

const { t } = useI18n()

export interface AgentGraphNode {
  name: string
  type:
    | 'model'
    | 'tool'
    | 'router'
    | 'context_router'
    | 'parallel'
    | 'subgraph'
    | 'code'
  modelSlot?: string
  useTools?: boolean
  allowTools?: string[]
  toolName?: string
  codeWorkflow?: string
  subgraphRole?: string
  contextKey?: string
  branches?: { name: string; description?: string }[]
}

export interface AgentGraphEdge {
  from: string
  to?: string
  condition?: string
  branches?: { equals?: string; next: string }[]
}

export interface AgentWorkflowDefinition {
  description?: string
  models?: Record<string, any>
  graph: {
    entryPoint: string
    nodes: AgentGraphNode[]
    edges: AgentGraphEdge[]
  }
}

const props = defineProps<{
  open: boolean
  agentName?: string
  workflowName: string
  workflow: AgentWorkflowDefinition | null
  rawData?: any
}>()
const emit = defineEmits<{ 'update:open': [val: boolean] }>()

const editorRef = ref<InstanceType<typeof WorkflowEditor> | null>(null)

const TYPE_MAP: Record<string, string> = {
  model: 'LLM',
  router: 'SmartRouter',
  context_router: 'SmartRouter',
  tool: 'FunctionCall',
  parallel: 'Variable',
  subgraph: 'FunctionCall',
  code: 'FunctionCall',
}

function workflowToLogicFlowData(
  workflow: AgentWorkflowDefinition,
  t: (key: string, args?: Record<string, any>) => string
) {
  const { nodes, edges, entryPoint } = workflow.graph
  const models: Record<string, any> = workflow.models ?? {}

  // Helper: build nodeInfo from models config + node definition
  function buildNodeInfo(modelSlot: string, node?: AgentGraphNode) {
    const m = models[modelSlot]
    if (!m) return undefined
    const parts: string[] = []
    if (m.name && m.name !== 'default') parts.push(m.name)
    if (m.temperature !== undefined) parts.push(`temp=${m.temperature}`)
    if (m.maxTokens !== undefined) parts.push(`max=${m.maxTokens}`)
    const summary = parts.length
      ? `${modelSlot} · ${parts.join(' ')}`
      : modelSlot

    const details: { label: string; value: string; mono?: boolean }[] = []
    if (m.name)
      details.push({ label: t('claw.agent.workflowLabelModel'), value: m.name })
    if (m.temperature !== undefined)
      details.push({ label: 'temperature', value: String(m.temperature) })
    if (m.maxTokens !== undefined)
      details.push({ label: 'maxTokens', value: String(m.maxTokens) })
    if (node?.allowTools?.length)
      details.push({
        label: t('claw.agent.workflowLabelAvailableTools'),
        value: node.allowTools.join(', '),
        mono: true,
      })
    if (m.systemPrompt)
      details.push({
        label: t('claw.agent.workflowLabelSystemPrompt'),
        value: String(m.systemPrompt).trim(),
        mono: true,
      })
    return { summary, details }
  }
  const COL_W = 260
  const ROW_H = 100
  const COL_GAP = 80
  const ROW_GAP = 30
  const X0 = 150
  const Y0 = 100

  // Forward adjacency (only non-back edges) used for BFS depth assignment
  const fwdAdj = new Map<string, string[]>()
  nodes.forEach((n) => fwdAdj.set(n.name, []))
  edges.forEach((e) => {
    const nexts: string[] = []
    if (e.to && e.to !== '__end__') nexts.push(e.to)
    e.branches?.forEach((b) => {
      if (b.next !== '__end__') nexts.push(b.next)
    })
    nexts.forEach((t) => fwdAdj.get(e.from)?.push(t))
  })

  // BFS to assign column depth (skip already-visited to avoid cycles)
  const depth = new Map<string, number>()
  depth.set(entryPoint, 0)
  const queue = [entryPoint]
  while (queue.length) {
    const cur = queue.shift()!
    for (const nxt of fwdAdj.get(cur) ?? []) {
      if (!depth.has(nxt)) {
        depth.set(nxt, depth.get(cur)! + 1)
        queue.push(nxt)
      }
    }
  }
  const maxDepth = depth.size ? Math.max(...depth.values()) : 0
  nodes.forEach((n) => {
    if (!depth.has(n.name)) depth.set(n.name, maxDepth + 1)
  })

  const isBackEdge = (from: string, to: string) =>
    (depth.get(to) ?? 0) <= (depth.get(from) ?? 0)

  // Column = depth + 1 (col 0 reserved for __start__)
  const cols = new Map<number, string[]>()
  nodes.forEach((n) => {
    const col = depth.get(n.name)! + 1
    if (!cols.has(col)) cols.set(col, [])
    cols.get(col)!.push(n.name)
  })

  // Assign positions
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((ids, col) => {
    const x = X0 + col * (COL_W + COL_GAP)
    ids.forEach((id, row) => {
      pos.set(id, { x, y: Y0 + row * (ROW_H + ROW_GAP) })
    })
  })

  // __start__ at col 0
  pos.set('__start__', { x: X0, y: Y0 })

  // __end__ is intentionally omitted — workflow naturally ends when no outgoing edges exist

  // Build LogicFlow nodes
  // Pre-collect branch labels per router node from edges
  const nodeBranches = new Map<string, string[]>()
  edges.forEach((e) => {
    if (e.branches?.length) {
      nodeBranches.set(
        e.from,
        e.branches.map((b) => b.equals ?? '')
      )
    }
  })

  const lfNodes: any[] = [
    {
      id: '__start__',
      type: 'Start',
      x: X0,
      y: Y0,
      properties: { title: t('claw.agent.workflowNodeStart') },
    },
    ...nodes.map((n) => {
      const p = pos.get(n.name)!
      const properties: any = { title: n.name }
      if (n.type === 'model' && n.modelSlot) {
        properties.modelSlot = n.modelSlot
        const info = buildNodeInfo(n.modelSlot, n)
        if (info) properties.nodeInfo = info
      } else if (n.type === 'router' || n.type === 'context_router') {
        const branchLabels =
          n.branches?.map((branch) => branch.name) ?? nodeBranches.get(n.name)
        if (branchLabels?.length) {
          const branchDefs = branchLabels.map((label, i) => ({
            id: `b${i}`,
            name: label,
          }))
          properties.data = { branches: branchDefs }
          // outputs drives getDefaultAnchor to create per-branch right anchors
          // include 'default' to match the visual '默认' appended by SmartRouter/View.vue
          properties.outputs = [
            ...branchDefs.map((b) => ({ id: b.id })),
            { id: 'default' },
          ]
        }
        if (n.type === 'context_router' && n.contextKey) {
          properties.nodeInfo = {
            summary: n.contextKey,
            details: [
              {
                label: t('claw.agent.workflowLabelContextKey'),
                value: n.contextKey,
                mono: true,
              },
            ],
          }
        }
      } else if (n.type === 'code') {
        const details: { label: string; value: string; mono?: boolean }[] = []
        if (n.codeWorkflow)
          details.push({
            label: t('claw.agent.workflowLabelWorkflowFunction'),
            value: n.codeWorkflow,
            mono: true,
          })
        if (details.length)
          properties.nodeInfo = {
            summary: n.codeWorkflow ?? t('claw.agent.workflowLabelCodeNode'),
            details,
          }
      } else if (n.type === 'tool') {
        const details: { label: string; value: string; mono?: boolean }[] = []
        if (n.toolName)
          details.push({
            label: t('claw.agent.workflowLabelToolName'),
            value: n.toolName,
            mono: true,
          })
        if (details.length)
          properties.nodeInfo = {
            summary: n.toolName ?? t('claw.agent.workflowLabelToolCall'),
            details,
          }
      } else if (n.type === 'subgraph' && n.subgraphRole) {
        properties.nodeInfo = {
          summary: n.subgraphRole,
          details: [
            {
              label: t('claw.agent.workflowLabelSubgraphRole'),
              value: n.subgraphRole,
            },
          ],
        }
      }
      return {
        id: n.name,
        type: TYPE_MAP[n.type] ?? 'FunctionCall',
        x: p.x,
        y: p.y,
        properties,
      }
    }),
  ]

  // Build LogicFlow edges
  const lfEdges: any[] = []
  let idx = 0

  // __start__ → entryPoint
  lfEdges.push({
    id: 'e_start',
    type: 'default-edge',
    sourceNodeId: '__start__',
    targetNodeId: entryPoint,
    sourceAnchorId: 'out',
    targetAnchorId: 'in',
  })

  // actual workflow edges (skip targets to __end__ as there's no End node)
  edges.forEach((e) => {
    if (e.to && e.to !== '__end__') {
      const back = isBackEdge(e.from, e.to)
      const fromNode = nodes.find((n) => n.name === e.from)
      const isRouter =
        fromNode?.type === 'router' || fromNode?.type === 'context_router'
      lfEdges.push({
        id: `e_${idx++}`,
        type: back ? 'loop-edge' : 'default-edge',
        sourceNodeId: e.from,
        targetNodeId: e.to,
        sourceAnchorId: isRouter ? 'default' : 'out',
        targetAnchorId: 'in',
      })
    }
    e.branches?.forEach((b, branchIdx) => {
      if (b.next === '__end__') return
      const back = isBackEdge(e.from, b.next)
      // Use branch-specific anchor if this is a router node
      const fromNode = nodes.find((n) => n.name === e.from)
      const isRouter =
        fromNode?.type === 'router' || fromNode?.type === 'context_router'
      const srcAnchor = isRouter ? `b${branchIdx}` : 'out'
      lfEdges.push({
        id: `e_${idx++}`,
        type: back ? 'loop-edge' : 'default-edge',
        sourceNodeId: e.from,
        targetNodeId: b.next,
        sourceAnchorId: srcAnchor,
        targetAnchorId: 'in',
        properties: { label: b.equals ?? '' },
      })
    })
  })

  return { nodes: lfNodes, edges: lfEdges }
}

function hasValidNodePosition(node: any): boolean {
  // (x:0,y:0) 是 workflowBuilder 的默认值，不代表真实位置
  if (Number(node?.x) === 0 && Number(node?.y) === 0) return false
  return Number.isFinite(Number(node?.x)) && Number.isFinite(Number(node?.y))
}

function autoLayoutRawData(rawData: any) {
  const nodes = Array.isArray(rawData?.nodes) ? rawData.nodes : []
  if (nodes.length === 0 || nodes.every(hasValidNodePosition)) return rawData

  const edges = Array.isArray(rawData?.edges) ? rawData.edges : []
  const COL_W = 260
  const ROW_H = 100
  const COL_GAP = 80
  const ROW_GAP = 30
  const X0 = 150
  const Y0 = 100
  const nodeIds = nodes.map((node: any) => String(node.id))
  const nodeIdSet = new Set(nodeIds)
  const adjacency = new Map<string, string[]>()
  nodeIds.forEach((id: string) => adjacency.set(id, []))
  edges.forEach((edge: any) => {
    const from = String(edge.sourceNodeId ?? '')
    const to = String(edge.targetNodeId ?? '')
    if (nodeIdSet.has(from) && nodeIdSet.has(to)) {
      adjacency.get(from)?.push(to)
    }
  })

  const entryId = nodeIdSet.has('__start__') ? '__start__' : nodeIds[0]
  const depth = new Map<string, number>()
  const queue = [entryId]
  depth.set(entryId, 0)
  while (queue.length) {
    const current = queue.shift()!
    for (const next of adjacency.get(current) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, depth.get(current)! + 1)
        queue.push(next)
      }
    }
  }
  const maxDepth = depth.size ? Math.max(...depth.values()) : 0
  nodeIds.forEach((id: string) => {
    if (!depth.has(id)) depth.set(id, maxDepth + 1)
  })

  const cols = new Map<number, string[]>()
  nodeIds.forEach((id: string) => {
    const col = depth.get(id) ?? 0
    if (!cols.has(col)) cols.set(col, [])
    cols.get(col)!.push(id)
  })
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((ids, col) => {
    ids.forEach((id, row) => {
      pos.set(id, {
        x: X0 + col * (COL_W + COL_GAP),
        y: Y0 + row * (ROW_H + ROW_GAP),
      })
    })
  })

  return {
    ...rawData,
    nodes: nodes.map((node: any) => ({
      ...node,
      ...(pos.get(String(node.id)) ?? {}),
    })),
    edges: edges.map((edge: any) => ({ ...edge })),
  }
}

function getEditorData() {
  if (props.rawData) return autoLayoutRawData(props.rawData)
  if (props.workflow) return workflowToLogicFlowData(props.workflow, t)
  return null
}

function onAfterOpenChange(open: boolean) {
  if (!open) return
  // 先 nextTick 等待 Vue DOM 更新完成，再 requestAnimationFrame 等待浏览器完成至少一次渲染，
  // 确保 WorkflowEditor 的容器尺寸已就绪，避免 fitView 计算错误导致节点显示不全
  nextTick(() => {
    requestAnimationFrame(() => {
      const data = getEditorData()
      if (data) editorRef.value?.setData(data)
    })
  })
}

// 保留 watch 作为兼容兜底：若弹窗已经打开时 workflow/rawData 才到位，则补充一次 setData
watch(
  () => [props.workflow, props.rawData],
  () => {
    if (!props.open) return
    nextTick(() => {
      requestAnimationFrame(() => {
        const data = getEditorData()
        if (data) editorRef.value?.setData(data)
      })
    })
  }
)
</script>

<template>
  <a-modal
    :open="open"
    :title="null"
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    :styles="{ body: { padding: 0 } }"
    @cancel="emit('update:open', false)"
    @after-open-change="onAfterOpenChange"
  >
    <div class="flex flex-col" style="height: 80vh">
      <!-- Header -->
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-100"
      >
        <div>
          <div
            class="font-semibold text-gray-800 text-sm flex items-center gap-1.5"
          >
            <span v-if="agentName" class="text-gray-400 font-normal">{{
              agentName
            }}</span>
            <span v-if="agentName" class="text-gray-300">/</span>
            <span>{{ workflowName }}</span>
          </div>
          <div
            v-if="workflow?.description"
            class="text-xs text-gray-400 mt-0.5"
          >
            {{ workflow.description }}
          </div>
        </div>
      </div>

      <!-- Graph area -->
      <div class="flex-1 relative overflow-hidden">
        <WorkflowEditor ref="editorRef" view-only />
      </div>
    </div>
  </a-modal>
</template>
