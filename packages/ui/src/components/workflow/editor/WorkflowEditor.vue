<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import LogicFlow from '@logicflow/core'
import '@logicflow/core/dist/index.css'
import {
  setEditor,
  getNodeNewTitle,
  setNodePropertiesById,
} from './core/global'
import { initEditor, builtinNodes, nativeNodes, userNodes } from './base'
import FloatingToolbar from './components/FloatingToolbar.vue'
import NodeConfigPanel from './components/NodeConfigPanel.vue'
import NodeSelector from './components/NodeSelector.vue'
import NodeContextMenu from './components/NodeContextMenu.vue'

const props = defineProps<{
  viewOnly?: boolean
  runMode?: boolean
  hideToolbar?: boolean
}>()

const MAX_AUTO_ZOOM = 1.5 // 自动缩放最大倍率，防止节点过少时显示过大

const containerRef = ref<HTMLElement | null>(null)
const zoomLevel = ref(1)
const selectedNodeId = ref<string | null>(null)
const selectedNodeProperties = ref<any>(null)
const nodeSelectorRef = ref<InstanceType<typeof NodeSelector> | null>(null)
const contextMenuRef = ref<InstanceType<typeof NodeContextMenu> | null>(null)
let lf: LogicFlow | null = null
let ignoreHistoryChange = false
let pendingData: any = null

type NodeActionDetail = {
  action: 'runToHere' | 'clearNodeRunData' | 'clearAllRunData' | 'deleteNode'
  nodeId: string
  nodeType: string
}

const emit = defineEmits<{ change: [data: any]; runToNode: [nodeId: string] }>()

onMounted(() => {
  if (!containerRef.value) {
    console.warn(
      '[WorkflowEditor] onMounted: containerRef is null, cannot init'
    )
    return
  }
  console.log('[WorkflowEditor] onMounted: container size', {
    offsetWidth: containerRef.value.offsetWidth,
    offsetHeight: containerRef.value.offsetHeight,
    clientWidth: containerRef.value.clientWidth,
    clientHeight: containerRef.value.clientHeight,
  })
  lf = new LogicFlow({
    container: containerRef.value,
    grid: {
      size: 10,
      visible: true,
      type: 'dot',
      config: { color: '#e5e7eb', thickness: 1 },
    },
    keyboard: { enabled: true },
    animation: true,
    adjustEdge: false,
    allowResize: false,
    stopMoveGraph: false,
    nodeTextEdit: false,
    edgeTextEdit: false,
  })
  setEditor(lf)
  initEditor(lf)
  console.log('[WorkflowEditor] initEditor done, rendering empty graph')
  lf.render({})
  if (pendingData) {
    const data = pendingData
    pendingData = null
    requestAnimationFrame(() => setData(data))
  }

  if (props.viewOnly) {
    lf.updateEditConfig({
      stopMoveGraph: false,
      adjustNodePosition: true,
      adjustEdge: false,
      hideAnchors: false,
      nodeTextEdit: false,
      edgeTextEdit: false,
    })
  } else if (props.runMode) {
    lf.updateEditConfig({
      adjustNodePosition: true,
      hideAnchors: true,
      nodeTextEdit: false,
      edgeTextEdit: false,
    })
  }
  lf.updateEditConfig({
    hoverOutline: false,
    nodeSelectedOutline: false,
    edgeSelectedOutline: false,
  })

  watch(
    () => props.runMode,
    (val) => {
      if (!lf) return
      if (val) {
        lf.updateEditConfig({
          adjustNodePosition: true,
          hideAnchors: true,
          nodeTextEdit: false,
          edgeTextEdit: false,
        })
      } else {
        lf.updateEditConfig({
          adjustNodePosition: true,
          hideAnchors: false,
        })
      }
    }
  )

  lf.on('node:click', ({ data }: any) => {
    selectNode(data.id, data.properties, data.type)
  })
  lf.on('edge:click', () => {
    clearSelectedNodeState()
    selectedNodeId.value = null
    selectedNodeProperties.value = null
  })
  lf.on('blank:click', () => {
    clearSelectedNode()
  })
  lf.on('node:contextmenu', ({ data, e }: any) => {
    if (props.viewOnly) return
    e.preventDefault()
    contextMenuRef.value?.show(data.id, data.type, e.clientX, e.clientY)
  })
  lf.on('node:properties-change', ({ id }: any) => {
    if (selectedNodeId.value === id) {
      const node = lf!.getNodeModelById(id)
      if (node)
        selectedNodeProperties.value = {
          ...node.getProperties(),
          type: node.type,
        }
    }
    emit('change', lf!.getGraphData())
  })
  lf.on('graph:transform', ({ transform }: any) => {
    zoomLevel.value = transform?.SCALE_X ?? 1
  })
  lf.on('history:change', () => {
    if (!ignoreHistoryChange) emit('change', lf!.getGraphData())
  })
  window.addEventListener('workflow-node-action', onNodeAction as any)
})

onBeforeUnmount(() => {
  console.log('[WorkflowEditor] onBeforeUnmount: destroying lf', {
    hasLf: !!lf,
    containerSize: containerRef.value
      ? {
          w: containerRef.value.offsetWidth,
          h: containerRef.value.offsetHeight,
        }
      : null,
  })
  lf?.destroy?.()
  lf = null
  window.removeEventListener('workflow-node-action', onNodeAction as any)
})

function getData() {
  const data = lf?.getGraphData() as any
  if (data) {
    // 保存时过滤 width/height，避免固定尺寸干扰布局
    ;(data.nodes as any[]).forEach((node: any) => {
      if (node.properties) {
        delete node.properties.width
        delete node.properties.height
        delete node.properties.selectedNode
        delete node.properties.nodeActionsEnabled
      }
    })
    // 保存视口信息
    if (lf) {
      const tm = lf.graphModel.transformModel
      data.viewPositionX = tm.TRANSLATE_X
      data.viewPositionY = tm.TRANSLATE_Y
      data.viewScale = tm.SCALE_X
    }
  }
  return data
}

function withTransientNodeProperties(data: any) {
  if (!data?.nodes) return data
  return {
    ...data,
    nodes: data.nodes.map((node: any) => ({
      ...node,
      properties: {
        ...(node.properties || {}),
        nodeActionsEnabled: !props.viewOnly,
      },
    })),
  }
}

function computeAutoLayout(data: any): any {
  const nodes: any[] = data?.nodes || []
  const edges: any[] = data?.edges || []
  if (!nodes.length) return data

  // 如果所有节点都已有有效的非零位置信息，跳过自动排版
  // (x:0,y:0 是 workflowBuilder 的默认值，不代表真实位置)
  const allHavePos = nodes.every((n) => n.x != null && n.y != null)
  const allAtOrigin = nodes.every((n) => n.x === 0 && n.y === 0)
  if (allHavePos && !allAtOrigin) return data

  // 构建邻接表
  const children = new Map<string, string[]>()
  const parents = new Map<string, string[]>()
  nodes.forEach((n) => {
    children.set(n.id, [])
    parents.set(n.id, [])
  })
  edges.forEach((e) => {
    children.get(e.sourceNodeId)?.push(e.targetNodeId)
    parents.get(e.targetNodeId)?.push(e.sourceNodeId)
  })

  // BFS 分配深度（拓扑排序层级）
  const depth = new Map<string, number>()
  const queue: string[] = []
  nodes.forEach((n) => {
    if ((parents.get(n.id) ?? []).length === 0) {
      depth.set(n.id, 0)
      queue.push(n.id)
    }
  })
  while (queue.length > 0) {
    const id = queue.shift()!
    const d = depth.get(id) ?? 0
    for (const childId of children.get(id) ?? []) {
      if ((depth.get(childId) ?? -1) < d + 1) {
        depth.set(childId, d + 1)
        queue.push(childId)
      }
    }
  }

  // 按深度分组
  const levelNodes = new Map<number, string[]>()
  nodes.forEach((n) => {
    const d = depth.get(n.id) ?? 0
    if (!levelNodes.has(d)) levelNodes.set(d, [])
    levelNodes.get(d)!.push(n.id)
  })

  const nodeMap = new Map(nodes.map((n) => [n.id, n]))

  // 估算节点高度（顶部 header+边距 + 每个输入字段高度）
  function estimateHeight(node: any): number {
    const fields: any[] = node.properties?.inputFields ?? []
    const base = 88
    if (!fields.length) return base
    return (
      base +
      fields.reduce(
        (sum: number, f: any) =>
          sum + (f.widget === 'textarea' || f.type === 'textarea' ? 64 : 24),
        0
      )
    )
  }

  const MAX_COLS_PER_ROW = 5
  const COL_X_START = 150
  const COL_WIDTH = 280
  const ROW_Y_START = 100
  const ROW_GAP = 50
  const GRID_ROW_GAP = 200

  // 计算每个网格行的最大高度（用于确定下一行的Y起始位置）
  const gridRowMaxHeights = new Map<number, number>()
  levelNodes.forEach((nodeIds, col) => {
    const gridRow = Math.floor(col / MAX_COLS_PER_ROW)
    const totalH = nodeIds.reduce((sum, id) => {
      const node = nodeMap.get(id)!
      return sum + estimateHeight(node) + ROW_GAP
    }, 0)
    gridRowMaxHeights.set(
      gridRow,
      Math.max(gridRowMaxHeights.get(gridRow) ?? 0, totalH)
    )
  })

  // 计算每个网格行的Y起始位置
  const gridRowYStart = new Map<number, number>()
  let baseY = ROW_Y_START
  const maxGridRow =
    gridRowMaxHeights.size > 0
      ? Math.max(...Array.from(gridRowMaxHeights.keys()))
      : 0
  for (let r = 0; r <= maxGridRow; r++) {
    gridRowYStart.set(r, baseY)
    baseY += (gridRowMaxHeights.get(r) ?? 0) + GRID_ROW_GAP
  }

  const positions = new Map<string, { x: number; y: number }>()
  levelNodes.forEach((nodeIds, col) => {
    const gridRow = Math.floor(col / MAX_COLS_PER_ROW)
    const colInRow = col % MAX_COLS_PER_ROW
    let topY = gridRowYStart.get(gridRow) ?? ROW_Y_START
    for (const id of nodeIds) {
      const node = nodeMap.get(id)!
      const h = estimateHeight(node)
      positions.set(id, {
        x: COL_X_START + colInRow * COL_WIDTH,
        y: topY + h / 2,
      })
      topY += h + ROW_GAP
    }
  })

  return {
    ...data,
    nodes: nodes.map((n) => ({
      ...n,
      x: positions.get(n.id)?.x ?? COL_X_START,
      y: positions.get(n.id)?.y ?? ROW_Y_START,
    })),
  }
}

function normalizeEdgeAnchors(data: any): any {
  const nodes: any[] = data?.nodes || []
  const edges: any[] = data?.edges || []
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))

  const normalizedEdges = edges.map((edge) => {
    const sourceAnchorId =
      edge.sourceAnchorId === 'output' ? 'out' : edge.sourceAnchorId || 'out'
    const targetAnchorId =
      edge.targetAnchorId === 'input' ? 'in' : edge.targetAnchorId || 'in'
    return {
      ...edge,
      sourceAnchorId,
      targetAnchorId,
    }
  })

  const requiredOutputs = new Map<string, Set<string>>()
  normalizedEdges.forEach((edge) => {
    if (!edge.sourceNodeId) return
    const set = requiredOutputs.get(edge.sourceNodeId) ?? new Set<string>()
    set.add(edge.sourceAnchorId || 'out')
    requiredOutputs.set(edge.sourceNodeId, set)
  })

  const normalizedNodes = nodes.map((node) => {
    const outputs = Array.isArray(node.properties?.outputs)
      ? [...node.properties.outputs]
      : []
    const outputIds = new Set(outputs.map((item: any) => String(item.id)))
    for (const outputId of requiredOutputs.get(node.id) ?? []) {
      if (!outputIds.has(outputId)) {
        outputs.push({ id: outputId, type: 'default' })
        outputIds.add(outputId)
      }
    }
    const fallbackOutputs =
      outputs.length > 0 || nodeMap.has(node.id) ? outputs : [{ id: 'out' }]
    return {
      ...node,
      properties: {
        ...(node.properties || {}),
        outputs: fallbackOutputs,
      },
    }
  })

  return {
    ...data,
    nodes: normalizedNodes,
    edges: normalizedEdges,
  }
}

function setData(data: any) {
  if (data && lf) {
    // 清理残留的 End 类型节点（历史脏数据），避免 LogicFlow 报未注册节点错误
    const endNodeIds = new Set<string>()
    const cleanNodes = (data.nodes || []).filter((n: any) => {
      if (n.type === 'End') {
        endNodeIds.add(n.id)
        return false
      }
      return true
    })
    const cleanEdges = (data.edges || []).filter(
      (e: any) =>
        !endNodeIds.has(e.targetNodeId) && !endNodeIds.has(e.sourceNodeId)
    )
    const cleanData = normalizeEdgeAnchors({
      ...data,
      nodes: cleanNodes,
      edges: cleanEdges,
    })
    console.log('[WorkflowEditor] setData called', {
      nodeCount: data.nodes?.length,
      edgeCount: data.edges?.length,
      filteredEnd: endNodeIds.size,
      cleanNodeCount: cleanNodes.length,
      cleanEdgeCount: cleanEdges.length,
    })
    // Normalize edge types: unrecognized types (e.g. 'default' from agentGraphBuilder)
    // are mapped to 'default-edge' to avoid LogicFlow "找不到xx对应的边" errors
    const VALID_EDGE_TYPES = new Set([
      'default-edge',
      'loop-edge',
      'flow',
      'default',
    ])
    ;(cleanData.edges || []).forEach((edge: any) => {
      if (!VALID_EDGE_TYPES.has(edge.type)) {
        console.warn('[WorkflowEditor] setData: normalizing edge type', {
          edgeId: edge.id,
          fromType: edge.type,
          toType: 'default-edge',
        })
        edge.type = 'default-edge'
      }
    })
    ignoreHistoryChange = true
    const layoutedData = computeAutoLayout(
      withTransientNodeProperties(cleanData)
    )
    console.log('[WorkflowEditor] computeAutoLayout result', {
      nodeCount: layoutedData.nodes?.length,
      edgeCount: layoutedData.edges?.length,
      sampleNode: layoutedData.nodes?.[0]
        ? {
            id: layoutedData.nodes[0].id,
            x: layoutedData.nodes[0].x,
            y: layoutedData.nodes[0].y,
          }
        : null,
    })
    if (containerRef.value) containerRef.value.style.opacity = '0'
    lf.render(layoutedData)
    console.log('[WorkflowEditor] lf.render() completed, checking graphModel', {
      nodeModelCount: lf.graphModel.nodes.length,
      edgeModelCount: lf.graphModel.edges.length,
      containerOpacity: containerRef.value?.style.opacity,
    })
    const hasViewport =
      data.viewPositionX !== undefined &&
      data.viewPositionY !== undefined &&
      data.viewScale !== undefined

    // 使用 requestAnimationFrame 轮询等待容器就绪后执行 fitView / 恢复视口，
    // 替代固定 setTimeout（解决 Modal 场景下容器尺寸未就绪时 fitView 计算错误导致节点显示不全的问题）
    let attempts = 0
    const maxAttempts = 60 // ~1s, 足够 Modal 动画完成

    function onContainerReady() {
      if (!lf) {
        console.warn('[WorkflowEditor] onContainerReady: lf is null, aborting')
        return
      }
      attempts++

      if (hasViewport) {
        // 保存的视口：立即恢复，不需要等容器尺寸
        const tm = lf.graphModel.transformModel as any
        tm.TRANSLATE_X = data.viewPositionX
        tm.TRANSLATE_Y = data.viewPositionY
        tm.SCALE_X = data.viewScale
        tm.SCALE_Y = data.viewScale
        zoomLevel.value = data.viewScale
        lf.graphModel.transformModel.translate(0, 0)
        if (containerRef.value) containerRef.value.style.opacity = '1'
        ignoreHistoryChange = false
        return
      }

      // 容器无视口数据：等待容器尺寸非零后再 fitView
      if (!containerRef.value) {
        console.warn('[WorkflowEditor] onContainerReady: containerRef is null')
        return
      }
      const { offsetWidth, offsetHeight } = containerRef.value
      if (offsetWidth > 0 && offsetHeight > 0) {
        console.log(
          '[WorkflowEditor] onContainerReady: container ready, executing fitView',
          {
            offsetWidth,
            offsetHeight,
            attempts,
          }
        )
        ;(lf.graphModel as any).width = offsetWidth
        ;(lf.graphModel as any).height = offsetHeight
        lf.fitView()
        // 限制最大缩放，避免节点过少时显示过大
        const curScale = (lf.graphModel.transformModel as any).SCALE_X
        if (curScale > MAX_AUTO_ZOOM) {
          const cx = offsetWidth / 2
          const cy = offsetHeight / 2
          lf.zoom(MAX_AUTO_ZOOM, [cx, cy])
        }
        if (containerRef.value) containerRef.value.style.opacity = '1'
        ignoreHistoryChange = false
      } else if (attempts < maxAttempts) {
        console.log(
          '[WorkflowEditor] onContainerReady: container size zero, retrying',
          {
            attempts,
            offsetWidth,
            offsetHeight,
          }
        )
        requestAnimationFrame(onContainerReady)
      } else {
        console.warn(
          '[WorkflowEditor] onContainerReady: container size still zero after max attempts, showing anyway'
        )
        if (containerRef.value) containerRef.value.style.opacity = '1'
        ignoreHistoryChange = false
      }
    }

    requestAnimationFrame(onContainerReady)
  } else {
    if (data && !lf) pendingData = data
    console.warn('[WorkflowEditor] setData skipped:', {
      hasData: !!data,
      hasLf: !!lf,
    })
  }
}
function clearRunData() {
  if (!lf) return
  lf.graphModel.nodes.forEach((node: any) => {
    node.setProperties({
      ...node.getProperties(),
      status: 'idle',
      statusMsg: '',
      runInputs: {},
      runOutputs: {},
      runData: {},
    })
  })
  lf.graphModel.edges.forEach((edge: any) => {
    const p = edge.getProperties()
    if (p?.status) edge.setProperties({ ...p, status: undefined })
  })
}
function enterRunMode() {
  if (!lf) return
  lf.graphModel.edges.forEach((edge: any) => {
    edge.setProperties({ ...edge.getProperties(), status: 'running-mode' })
  })
}
function exitRunMode() {
  if (!lf) return
  lf.graphModel.edges.forEach((edge: any) => {
    const p = edge.getProperties()
    if (p?.status) edge.setProperties({ ...p, status: undefined })
  })
  lf.graphModel.nodes.forEach((node: any) => {
    const p = node.getProperties()
    if (p?.status && p.status !== 'idle') {
      node.setProperties({ ...p, status: 'idle', statusMsg: '' })
    }
  })
}
function setNodeStatus(
  nodeId: string,
  status: string,
  statusMsg?: string,
  nodeData?: any
) {
  const updates: Record<string, any> = { status, statusMsg: statusMsg || '' }
  if (nodeData?.runInputs !== undefined) updates.runInputs = nodeData.runInputs
  if (nodeData?.runOutputs !== undefined)
    updates.runOutputs = nodeData.runOutputs
  if (nodeData?.runData !== undefined) updates.runData = nodeData.runData
  setNodePropertiesById(nodeId, updates)
  if (!lf) return
  // 从目标节点视角着色入边：
  // - 节点实际执行（running/success）→ 入边绿色（路径已走）
  // - 节点被跳过（success_ignore）  → 入边灰色停止动画
  // - 节点失败（error）              → 入边红色
  let incomingEdgeStatus: string | null = null
  if (status === 'running' || status === 'success') {
    incomingEdgeStatus = 'success'
  } else if (status === 'error') {
    incomingEdgeStatus = 'error'
  } else if (status === 'success_ignore') {
    incomingEdgeStatus = 'stopped'
  }
  if (incomingEdgeStatus) {
    const graphData = lf.getGraphData() as any
    ;(graphData.edges as any[]).forEach((edge: any) => {
      if (edge.targetNodeId === nodeId) {
        const edgeModel = lf!.getEdgeModelById(edge.id)
        if (edgeModel)
          edgeModel.setProperties({
            ...edgeModel.getProperties(),
            status: incomingEdgeStatus,
          })
      }
    })
  }
}

function onZoomIn() {
  lf?.zoom(true)
}
function onZoomOut() {
  lf?.zoom(false)
}
function onResetZoom() {
  lf?.resetZoom()
  zoomLevel.value = 1
}
function onFitView() {
  if (!lf || !containerRef.value) return
  // 同步容器当前实际尺寸到 graphModel，避免 Modal 场景下初始化时尺寸为 0 导致 fitView 计算错误
  const { offsetWidth, offsetHeight } = containerRef.value
  if (offsetWidth > 0 && offsetHeight > 0) {
    ;(lf.graphModel as any).width = offsetWidth
    ;(lf.graphModel as any).height = offsetHeight
  }
  lf.fitView()
  // 限制最大缩放，避免节点过少时显示过大
  const curScale = (lf.graphModel.transformModel as any).SCALE_X
  if (curScale > MAX_AUTO_ZOOM) {
    lf.zoom(MAX_AUTO_ZOOM)
  }
  // 计算节点包围盒并居中画布
  centerGraphContent()
}

/** 计算所有节点包围盒，将视口平移到容器中心 */
function centerGraphContent() {
  if (!lf || !containerRef.value) return
  const { offsetWidth, offsetHeight } = containerRef.value
  if (offsetWidth <= 0 || offsetHeight <= 0) return
  const nodes = lf.graphModel.nodes
  if (nodes.length === 0) return
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  nodes.forEach((node: any) => {
    if (node.x < minX) minX = node.x
    if (node.x > maxX) maxX = node.x
    if (node.y < minY) minY = node.y
    if (node.y > maxY) maxY = node.y
  })
  const scale = (lf.graphModel.transformModel as any).SCALE_X
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const tm = lf.graphModel.transformModel as any
  tm.TRANSLATE_X = offsetWidth / 2 - centerX * scale
  tm.TRANSLATE_Y = offsetHeight / 2 - centerY * scale
  lf.graphModel.transformModel.translate(0, 0)
}
function onAddNode() {
  nodeSelectorRef.value?.show()
}

function clearNodeRunData(nodeId: string) {
  if (!lf) return
  const node = lf.getNodeModelById(nodeId)
  if (!node) return
  node.setProperties({
    ...node.getProperties(),
    status: 'idle',
    statusMsg: '',
    runInputs: {},
    runOutputs: {},
    runData: {},
  })
}

function onNodeAction(event: CustomEvent<NodeActionDetail>) {
  const detail = event.detail
  if (!detail?.nodeId || !lf) return
  if (props.viewOnly) return
  if (detail.action === 'runToHere') {
    emit('runToNode', detail.nodeId)
    return
  }
  if (detail.action === 'clearNodeRunData') {
    clearNodeRunData(detail.nodeId)
    return
  }
  if (detail.action === 'clearAllRunData') {
    clearRunData()
    return
  }
  if (detail.action === 'deleteNode') {
    if (detail.nodeType === 'Start') return
    lf.deleteNode(detail.nodeId)
    if (selectedNodeId.value === detail.nodeId) clearSelectedNode()
  }
}

function onSelectNodeType(type: string) {
  if (!lf) return
  // Build title map from all node defs
  const allNodes = [...builtinNodes, ...nativeNodes, ...userNodes]
  const nodeDef = allNodes.find((n) => n.type === type) as any
  const title = getNodeNewTitle(nodeDef?.title || type)
  const inputFields = (nodeDef?.inputFields || []).map((f: any) => ({ ...f }))
  const outputFields = (nodeDef?.outputFields || []).map((f: any) => ({
    ...f,
  }))
  const outputs =
    outputFields.length > 0
      ? outputFields.map((f: any) => ({ id: f.name }))
      : [{ id: 'out' }]
  const { graphModel } = lf
  const x =
    graphModel.width / 2 -
    graphModel.transformModel.TRANSLATE_X / graphModel.transformModel.SCALE_X
  const y =
    graphModel.height / 2 -
    graphModel.transformModel.TRANSLATE_Y / graphModel.transformModel.SCALE_X
  // userNodes 使用 FunctionCall 类型，data.functionCallName 标识具体子类型
  const isUserNode = userNodes.some((n) => n.type === type)
  const isNativeNode = nativeNodes.some((n) => n.type === type)
  lf.addNode({
    type: isUserNode && !isNativeNode ? 'FunctionCall' : type,
    x,
    y,
    properties: {
      title,
      status: 'idle',
      inputFields,
      outputFields,
      outputs,
      nodeActionsEnabled: !props.viewOnly,
      data:
        isUserNode && !isNativeNode
          ? { functionCallName: type, ...(nodeDef?.defaultData ?? {}) }
          : { ...(nodeDef?.defaultData ?? {}) },
    },
  })
}

function closePanel() {
  clearSelectedNode()
}

function clearLogicFlowSelection() {
  const editor = lf as any
  editor?.clearSelectElements?.()
  editor?.graphModel?.clearSelectElements?.()
  editor?.graphModel?.selectElements?.clear?.()
  editor?.graphModel?.nodes?.forEach((node: any) => {
    node.setSelected?.(false)
    if ('isSelected' in node) node.isSelected = false
  })
}

function clearSelectedNodeState() {
  if (!lf) return
  lf.graphModel.nodes.forEach((node: any) => {
    const p = node.getProperties()
    if (p?.selectedNode) {
      node.setProperties({ ...p, selectedNode: false })
    }
  })
}

function selectLogicFlowNode(nodeId: string) {
  clearLogicFlowSelection()
  clearSelectedNodeState()
  const node = lf?.getNodeModelById(nodeId) as any
  node?.setProperties?.({ ...node.getProperties(), selectedNode: true })
}

function selectNode(nodeId: string, properties: any, type: string) {
  selectedNodeId.value = nodeId
  selectedNodeProperties.value = { ...properties, type }
  selectLogicFlowNode(nodeId)
}

function clearSelectedNode() {
  clearLogicFlowSelection()
  clearSelectedNodeState()
  selectedNodeId.value = null
  selectedNodeProperties.value = null
}

function selectFirstNode() {
  if (!lf) return
  const node = lf.graphModel.nodes[0]
  if (!node) return
  const properties = node.getProperties()
  selectNode(node.id, properties, node.type)
}

function selectNodeByType(type: string) {
  if (!lf) return false
  const node = lf.graphModel.nodes.find((item: any) => item.type === type)
  if (!node) return false
  const properties = node.getProperties()
  selectNode(node.id, properties, node.type)
  return true
}

function stopRunModeEdges() {
  if (!lf) return
  lf.graphModel.edges.forEach((edge: any) => {
    const p = edge.getProperties()
    if (p?.status === 'running-mode') {
      edge.setProperties({ ...p, status: 'stopped' })
    }
  })
}

defineExpose({
  getData,
  setData,
  clearRunData,
  enterRunMode,
  exitRunMode,
  setNodeStatus,
  stopRunModeEdges,
  selectFirstNode,
  selectNodeByType,
  clearSelectedNode,
  fitView: onFitView,
  zoomIn: onZoomIn,
  zoomOut: onZoomOut,
  resetZoom: onResetZoom,
})
</script>

<template>
  <div class="relative w-full h-full">
    <div
      ref="containerRef"
      :class="[
        'w-full h-full transition-opacity duration-200',
        props.viewOnly ? 'lf-view-only-container' : '',
      ]"
    />
    <FloatingToolbar
      v-if="!props.hideToolbar"
      :zoom-level="zoomLevel"
      :view-only="props.viewOnly"
      @zoom-in="onZoomIn"
      @zoom-out="onZoomOut"
      @reset-zoom="onResetZoom"
      @fit-view="onFitView"
      @add-node="onAddNode"
    />
    <NodeConfigPanel
      :open="!!(selectedNodeId && selectedNodeProperties)"
      :selected-node-id="selectedNodeId"
      :selected-node-properties="selectedNodeProperties"
      :readonly="viewOnly || runMode"
      @close="closePanel"
    />
    <NodeSelector
      v-if="!viewOnly && !runMode"
      ref="nodeSelectorRef"
      @select="onSelectNodeType"
    />
    <NodeContextMenu
      ref="contextMenuRef"
      @run-to-node="(id) => emit('runToNode', id)"
    />
  </div>
</template>

<style>
/* 修复 Node 节点右侧被裁剪（状态图标被隐藏） */
.lf-html-node {
  overflow: visible !important;
}
.lf-html-node foreignObject {
  overflow: visible !important;
}
/* 隐藏贝塞尔曲线的控制点 */
.lf-bezier-adjust-point {
  display: none !important;
}
.lf-bezier-adjust-line {
  display: none !important;
}
/* 隐藏选中/hover 时的灰色虚线轮廓（SVG OutlineOverlay） */
.lf-outline {
  display: none !important;
}
/* 运行中节点高亮 */
[data-node-status='running'] > * {
  outline: 2px solid #3b82f6;
  border-color: #3b82f6 !important;
  border-radius: 0.5rem;
}
@keyframes node-running-glow {
  0%,
  100% {
    box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.3);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(59, 130, 246, 0.08);
  }
}
[data-node-status='running'] > * {
  animation: node-running-glow 1.2s ease-in-out infinite;
}
/* 节点选中态只改变卡片边框，取消选中后恢复节点自身灰色边框 */
[data-selected-node='true'] > * {
  border-color: #f97316 !important;
}
[data-selected-node=''] > * {
  border-color: #e5e7eb;
}
/* 运行中虚线边流动动画（仅 running-mode 状态） */
.lf-graph .edge-running-mode path {
  animation: edge-flow 0.8s linear infinite;
}
@keyframes edge-flow {
  from {
    stroke-dashoffset: 18;
  }
  to {
    stroke-dashoffset: 0;
  }
}
/* 预览模式：锚点圆圈始终可见（不需要 hover 才显示） */
.lf-view-only-container .lf-node-anchor-hover {
  visibility: visible !important;
  pointer-events: none;
}
</style>
