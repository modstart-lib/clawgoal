import type { App } from 'vue'
import { createApp, defineComponent, h, ref } from 'vue'
import Antd from 'ant-design-vue'
import { HtmlNode } from '@logicflow/core'
import { vueNodesMap } from './registry'
import i18n from '../../../../locale'
import { pinia } from '../../../../stores/pinia'

type NodeAppEntry = {
  app: App
  propsRef: ReturnType<typeof ref>
  wrapper: HTMLElement
  ro: ResizeObserver
}

// 以 graphModel 为 key 隔离不同编辑器实例的节点 Vue App，
// 避免 WorkflowEdit 与 WorkflowLogViewDialog 同时打开时 nodeId 冲突
const editorNodeMaps = new WeakMap<any, Map<string, NodeAppEntry>>()

function getNodeApps(graphModel: any): Map<string, NodeAppEntry> {
  if (!editorNodeMaps.has(graphModel)) {
    editorNodeMaps.set(graphModel, new Map())
  }
  return editorNodeMaps.get(graphModel)!
}

function findAnchor(node: any, anchorId?: string) {
  const anchors = node?.getDefaultAnchor?.() || node?.anchors || []
  if (!anchors.length) return null
  if (anchorId) {
    const matched = anchors.find((anchor: any) => anchor.id === anchorId)
    if (matched) return matched
  }
  return anchors[0]
}

function refreshEdgePoint(edge: any) {
  const startAnchor = findAnchor(edge.sourceNode, edge.sourceAnchorId)
  const endAnchor = findAnchor(edge.targetNode, edge.targetAnchorId)
  if (startAnchor)
    edge.updateStartPoint?.({ x: startAnchor.x, y: startAnchor.y })
  if (endAnchor) edge.updateEndPoint?.({ x: endAnchor.x, y: endAnchor.y })
  edge.initPoints?.()
}

function refreshNodeEdges(model: any) {
  model.graphModel.edges.forEach((edge: any) => {
    if (edge.sourceNodeId === model.id || edge.targetNodeId === model.id) {
      refreshEdgePoint(edge)
    }
  })
}

function omitSelectedNode(properties: any) {
  if (!properties || typeof properties !== 'object') return properties
  const { selectedNode: _selectedNode, ...rest } = properties
  return rest
}

// 使用 requestAnimationFrame 防抖合并 syncModelHeight 调用，
// 避免 ResizeObserver 与属性更新触发的重复计算导致布局抖动
const _pendingSync = new WeakMap<any, number>()
function debounceSyncModelHeight(wrapper: HTMLElement, model: any) {
  if (_pendingSync.has(model)) cancelAnimationFrame(_pendingSync.get(model)!)
  _pendingSync.set(
    model,
    requestAnimationFrame(() => {
      _pendingSync.delete(model)
      const h = wrapper.scrollHeight
      if (h > 10 && Math.round(h) !== model.height) {
        model.height = Math.round(h)
        refreshNodeEdges(model)
      }
    })
  )
}

export class VueNodeView extends HtmlNode {
  shouldUpdate() {
    return true
  }

  setHtml(rootEl: SVGForeignObjectElement) {
    const { model } = this.props as any
    const nodeId = model.id
    const config = vueNodesMap[model.type]
    if (!config) {
      console.warn(
        `[VueNodeView] node type "${model.type}" not found in vueNodesMap, skipping render`,
        { nodeId }
      )
      return
    }

    const properties = model.getProperties()
    const nodeApps = getNodeApps(model.graphModel)

    if (nodeApps.has(nodeId)) {
      const entry = nodeApps.get(nodeId)!
      const prevProperties = entry.propsRef.value as any

      // 直接更新 data 属性（CSS 选择器读取，不影响布局）
      entry.wrapper.dataset.nodeStatus = properties.status || ''
      entry.wrapper.dataset.selectedNode = properties.selectedNode ? 'true' : ''

      // 属性未变化 → 跳过重渲染，无需同步高度（ResizeObserver 负责后续变化）
      if (
        JSON.stringify(omitSelectedNode(prevProperties)) ===
        JSON.stringify(omitSelectedNode(properties))
      ) {
        return
      }

      // 属性已变化 → 更新回应式 ref 触发 Vue 重渲染
      const prevOutputs = JSON.stringify(prevProperties?.outputs)
      const nextOutputs = JSON.stringify(properties?.outputs)
      entry.propsRef.value = properties

      // RAF 在下一帧绘制前同步高度，消除 setTimeout(80) 导致的跳变闪烁
      requestAnimationFrame(() => {
        const h = entry.wrapper.scrollHeight
        if (h > 10 && Math.round(h) !== model.height) {
          model.height = Math.round(h)
        }
        if (prevOutputs !== nextOutputs) refreshNodeEdges(model)
      })
      return
    }

    console.log(`[VueNodeView] rendering node`, {
      nodeId,
      type: model.type,
      configType: config?.type,
      rootElExists: !!rootEl,
    })

    rootEl.innerHTML = ''
    const wrapper = document.createElement('div')
    wrapper.style.cssText = `width:${model.width || 220}px;`
    wrapper.dataset.nodeStatus = properties.status || ''
    wrapper.dataset.selectedNode = properties.selectedNode ? 'true' : ''
    rootEl.appendChild(wrapper)

    const propsRef = ref(properties)

    const app = createApp(
      defineComponent({
        name: 'LfNodeWrapper',
        setup() {
          return () =>
            h(config.component, {
              node: model,
              properties: propsRef.value,
              'onUpdate:properties': (val: any) => {
                model.setProperties({ ...model.getProperties(), ...val })
              },
            })
        },
      })
    )
    app.use(Antd)
    app.use(i18n)
    app.use(pinia)
    app.mount(wrapper)

    const ro = new ResizeObserver(() => debounceSyncModelHeight(wrapper, model))
    ro.observe(wrapper)
    nodeApps.set(nodeId, { app, propsRef, wrapper, ro })
  }
}

export default VueNodeView
