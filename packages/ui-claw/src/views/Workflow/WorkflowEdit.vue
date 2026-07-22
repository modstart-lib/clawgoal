<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  Play,
  Square,
  Settings,
  Save,
  RotateCcw,
  PlayCircle,
  Clock,
  RefreshCw,
  ScrollText,
} from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import PageHeader from '@/components/PageHeader.vue'
import { useI18n } from 'vue-i18n'
import WorkflowEditor from '@/components/workflow/editor/WorkflowEditor.vue'
import './setup'
import WorkflowLogDialog from './WorkflowLogDialog.vue'
import WorkflowLogViewDialog from './WorkflowLogViewDialog.vue'
import WorkflowRunLogDialog from './WorkflowRunLogDialog.vue'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import {
  getWorkflow,
  editWorkflow,
  runWorkflow,
  cancelWorkflow,
  resumeWorkflow,
} from './api/workflow'
import { listWorkflowLogs, getWorkflowLog } from './api/workflowLog'
import { useWorkflowWs } from './composables/useWorkflowWs'
import { pushAsksHandler } from '@/composables/asksActionBus'
import { useAuth } from '@/composables/auth'
import { testActionSet, testActionUnset } from '@/utils/test'
import LoadingState from '@/components/LoadingState.vue'

const route = useRoute()
const auth = useAuth()
const { t } = useI18n()

const editorRef = ref<InstanceType<typeof WorkflowEditor> | null>(null)
const logDialogRef = ref<InstanceType<typeof WorkflowLogDialog> | null>(null)
const logViewDialogRef = ref<InstanceType<typeof WorkflowLogViewDialog> | null>(
  null
)
const runLogDialogRef = ref<InstanceType<typeof WorkflowRunLogDialog> | null>(
  null
)

const workflowId = computed(() => Number(route.params.id))
const workflowName = ref('')
const workflowTitle = ref('')
const workflowReadonly = ref(false)
const settingOpen = ref(false)
const settingForm = ref({ name: '' })
const loading = ref(false)
const running = ref(false)
const dirty = ref(false)
const currentLogId = ref<number | null>(null)

// 运行状态信息
const runStartTime = ref<number | null>(null)
const runEndTime = ref<number | null>(null)
const runStatus = ref<
  'idle' | 'running' | 'paused' | 'success' | 'failed' | 'cancelled'
>('idle')

// Asks 节点暂停等待用户选择
const asksDialogVisible = ref(false)
const asksOptions = ref<Array<{ id: string; label: string }>>([])
const asksNodeId = ref<string | null>(null)
const selectedAskId = ref<string | null>(null)

watch(asksDialogVisible, (v) => {
  if (v) selectedAskId.value = null
})

const flowWs = useWorkflowWs()
let unsubscribeFn: (() => void) | null = null
let unregisterAsksHandler: (() => void) | null = null
let stopRouteWatch: (() => void) | null = null
let loadingWorkflowPromise: Promise<void> | null = null

async function openAsksDialog() {
  if (asksOptions.value.length > 0) {
    asksDialogVisible.value = true
    return
  }
  // 选项为空时（如刷新后），从最新暂停记录中恢复
  try {
    const logs = await listWorkflowLogs(workflowId.value)
    const pausedLog = (logs as any[]).find((l: any) => l.status === 'paused')
    if (!pausedLog) return
    const logDetail = await getWorkflowLog(pausedLog.id)
    const nodes = (logDetail.data?.nodes || []) as any[]
    const asksNode = nodes.find(
      (n: any) => n.type === 'Asks' && n.properties?.status === 'pause'
    )
    if (!asksNode) return
    const opts = asksNode.properties?.runData?.options || []
    if (!opts.length) return
    currentLogId.value = pausedLog.id
    asksNodeId.value = asksNode.id
    asksOptions.value = opts
    runStatus.value = 'paused'
    flowWs.subscribe(pausedLog.id)
    // 注册事件处理以接收后续更新
    unsubscribeFn?.()
    unsubscribeFn = flowWs.onEvent(pausedLog.id, handleFlowEvent)
    asksDialogVisible.value = true
  } catch (e) {
    console.error('获取暂停状态失败', e)
  }
}

async function loadWorkflow() {
  if (!workflowId.value && !route.query.name) return
  loading.value = true
  running.value = false
  runStatus.value = 'idle'
  currentLogId.value = null
  asksOptions.value = []
  asksNodeId.value = null
  asksDialogVisible.value = false
  unsubscribeFn?.()

  let workflowData: any = null
  try {
    const workflow = await getWorkflow({
      id: workflowId.value || undefined,
      name: route.query.name ? String(route.query.name) : undefined,
      agentId: route.query.agentId ? Number(route.query.agentId) : undefined,
    })
    workflowName.value = workflow.title || workflow.name
    workflowTitle.value = workflow.title || workflow.name
    settingForm.value.name = workflow.title || workflow.name
    workflowReadonly.value = workflow.readonly
    workflowData = workflow.data
    dirty.value = false
  } catch (e: any) {
    console.error('[WorkflowEdit] 加载工作流失败', e)
    message.error(e?.message || t('flow.edit.loadFailed'))
  } finally {
    loading.value = false
  }

  // 等待 LoadingState 切换 slot，WorkflowEditor 挂载完成后再设数据
  if (workflowData) {
    await nextTick()
    if (editorRef.value) {
      editorRef.value.setData(workflowData)
    } else {
      console.warn('[WorkflowEdit] editorRef null after nextTick')
    }
  }
}

function reloadWorkflow() {
  loadingWorkflowPromise = loadWorkflow()
  return loadingWorkflowPromise
}

onMounted(async () => {
  unregisterAsksHandler = pushAsksHandler(openAsksDialog)
  // 初始化 WebSocket 连接（仅首次调用时实际建立）
  const token = auth.token
  if (token) useWorkflowWs(token)
  await reloadWorkflow()
  stopRouteWatch = watch(
    () => [route.params.id, route.query.name, route.query.agentId],
    () => {
      reloadWorkflow()
    }
  )
  testActionSet('page.ready', async () => {
    await loadingWorkflowPromise
  })
  testActionSet('workflow.selectFirstNode', () => {
    editorRef.value?.selectFirstNode()
  })
  testActionSet('workflow.selectNodeByType', (type: string) => {
    editorRef.value?.selectNodeByType(type)
  })
  testActionSet('workflow.closeNodePanel', () => {
    editorRef.value?.clearSelectedNode()
  })
  testActionSet('workflow.openSetting', () => openSetting())
  testActionSet('workflow.fillName', (name: string) => {
    settingForm.value.name = name
  })
  testActionSet('workflow.saveSetting', () => saveSetting())
  const seedChatOutputWorkflow = async (
    output?: string | { text?: string; image?: string; file?: string }
  ) => {
    const finalChatText =
      typeof output === 'string'
        ? output
        : output?.text || 'agent-all output text'
    const outputItems = [
      { type: 'text', value: finalChatText },
      ...(typeof output === 'object' && output?.image
        ? [{ type: 'image', value: output.image }]
        : []),
      ...(typeof output === 'object' && output?.file
        ? [{ type: 'file', value: output.file }]
        : []),
    ]
    const data = {
      status: 'idle',
      nodes: [
        {
          id: 'start',
          type: 'Start',
          x: 120,
          y: 120,
          properties: {
            title: 'Start',
            icon: '',
            status: 'idle',
            inputFields: [],
            outputFields: [],
            inputs: [],
            outputs: [{ id: 'out', type: 'right' }],
            data: {
              inputFields: [
                {
                  name: 'topic',
                  title: 'topic',
                  dataType: 'string',
                  widget: 'input',
                  defaultValue: 'agent-all',
                },
              ],
            },
          },
        },
        {
          id: 'outputText',
          type: 'ChatOutput',
          x: 460,
          y: 120,
          properties: {
            title: '对话输出',
            icon: '💬',
            status: 'idle',
            inputFields: [],
            outputFields: [
              {
                name: 'Text',
                title: 'Text',
                dataType: 'string',
                widget: 'textarea',
              },
              {
                name: 'Images',
                title: 'Images',
                dataType: 'array',
                widget: 'textarea',
              },
              {
                name: 'Files',
                title: 'Files',
                dataType: 'array',
                widget: 'textarea',
              },
            ],
            inputs: [{ id: 'in', type: 'left' }],
            outputs: [{ id: 'out', type: 'right' }],
            data: { outputs: outputItems },
          },
        },
      ],
      edges: [
        {
          id: 'edge_start_output',
          type: 'flow',
          sourceNodeId: 'start',
          targetNodeId: 'outputText',
          sourceAnchorId: 'out',
          targetAnchorId: 'in',
        },
      ],
      viewPositionX: 0,
      viewPositionY: 0,
      viewScale: 1,
    }
    editorRef.value?.setData(data)
    await editWorkflow({
      id: workflowId.value,
      inputSchema: [
        {
          name: 'topic',
          title: 'topic',
          dataType: 'string',
          widget: 'input',
          defaultValue: 'agent-all',
        },
      ],
      data,
    })
    dirty.value = false
  }
  testActionSet('workflow.seedChatOutput', seedChatOutputWorkflow)
  testActionSet('workflow.run', () => onRun())
  testActionSet('workflow.freshRun', () => onFreshRun())
  testActionSet('workflow.openLogs', () => openLogs())
  testActionSet('workflow.runAndWait', async () => {
    await onRun()
    const start = Date.now()
    while (
      ['running', 'paused'].includes(runStatus.value) &&
      Date.now() - start < 300_000
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (runStatus.value !== 'success') {
      throw new Error(`workflow run failed: ${runStatus.value}`)
    }
  })
})

onBeforeUnmount(() => {
  unsubscribeFn?.()
  unregisterAsksHandler?.()
  stopRouteWatch?.()
  testActionUnset('page.ready')
  testActionUnset('workflow.selectFirstNode')
  testActionUnset('workflow.selectNodeByType')
  testActionUnset('workflow.closeNodePanel')
  testActionUnset('workflow.openSetting')
  testActionUnset('workflow.fillName')
  testActionUnset('workflow.saveSetting')
  testActionUnset('workflow.seedChatOutput')
  testActionUnset('workflow.run')
  testActionUnset('workflow.freshRun')
  testActionUnset('workflow.openLogs')
  testActionUnset('workflow.runAndWait')
})

function onEditorChange(_data: any) {
  if (!running.value && !workflowReadonly.value) {
    dirty.value = true
  }
}

function handleFlowEvent(
  event: import('./composables/useWorkflowWs').FlowEvent
) {
  const logId = currentLogId.value
  if (!logId) return
  if (event.type === 'nodeStatusChange') {
    editorRef.value?.setNodeStatus(
      event.nodeId!,
      event.status!,
      event.statusMsg,
      event.nodeData
    )
    if (event.status === 'pause' && event.nodeData?.type === 'Asks') {
      asksNodeId.value = event.nodeId ?? null
      asksOptions.value = event.nodeData.runData?.options || []
    }
  } else if (event.type === 'nodeStart') {
    editorRef.value?.setNodeStatus(event.nodeId!, 'running')
  } else if (event.type === 'workflowStatusChange') {
    if (event.status === 'pause') {
      runStatus.value = 'paused'
      running.value = false
      runEndTime.value = Date.now()
      if (asksOptions.value.length > 0) {
        asksDialogVisible.value = true
      }
    } else if (event.status === 'cancelled') {
      running.value = false
      runStatus.value = 'cancelled'
      runEndTime.value = Date.now()
      editorRef.value?.stopRunModeEdges()
      flowWs.unsubscribe(logId)
      message.info(t('flow.edit.cancelled'))
    }
  } else if (event.type === 'workflowFinish') {
    if (runStatus.value === 'paused') return
    running.value = false
    runEndTime.value = Date.now()
    runStatus.value = event.success ? 'success' : 'failed'
    editorRef.value?.stopRunModeEdges()
    flowWs.unsubscribe(logId)
    if (event.success) message.success(t('flow.edit.runComplete'))
    else
      message.error(`${t('flow.edit.runFailed')}: ${event.errors?.[0] || ''}`)
  }
}

async function onRun(options?: { stopNodeId?: string; freshRun?: boolean }) {
  // Allow fresh run even when running (concurrent runs)
  if (!options?.freshRun && running.value) return

  // Fresh run: clear currentLogId so a new log is created
  if (options?.freshRun) {
    currentLogId.value = null
  }

  // 重置选择状态
  asksOptions.value = []
  asksNodeId.value = null
  asksDialogVisible.value = false
  // 先保存
  const data = editorRef.value?.getData()
  if (data && !workflowReadonly.value) {
    try {
      await editWorkflow({
        id: workflowId.value,
        data,
      })
      dirty.value = false
    } catch {}
  }
  editorRef.value?.clearRunData()
  editorRef.value?.enterRunMode()
  running.value = true
  runStatus.value = 'running'
  runStartTime.value = Date.now()
  runEndTime.value = null

  try {
    const runOptions: Record<string, any> = { ...options }
    // Reuse existing log if available (unless fresh run)
    if (currentLogId.value && !options?.freshRun) {
      runOptions.logId = currentLogId.value
    }
    delete runOptions.freshRun

    const { logId } = await runWorkflow(workflowId.value, runOptions)
    currentLogId.value = logId
    flowWs.subscribe(logId)
    unsubscribeFn?.()
    unsubscribeFn = flowWs.onEvent(logId, handleFlowEvent)
  } catch (e: any) {
    running.value = false
    runStatus.value = 'failed'
    runEndTime.value = Date.now()
    message.error(e?.message || t('flow.edit.startFailed'))
  }
}

async function onFreshRun() {
  await onRun({ freshRun: true })
}

async function onCancel() {
  if (!currentLogId.value) return
  await cancelWorkflow(currentLogId.value)
  running.value = false
  runStatus.value = 'cancelled'
  runEndTime.value = Date.now()
  editorRef.value?.stopRunModeEdges()
}

async function onRunToNode(nodeId: string) {
  await onRun({ stopNodeId: nodeId })
}

async function onAsksChoice(choiceId: string) {
  asksDialogVisible.value = false
  asksOptions.value = []
  asksNodeId.value = null
  selectedAskId.value = null
  if (!currentLogId.value) return
  try {
    running.value = true
    runStatus.value = 'running'
    await resumeWorkflow(currentLogId.value, choiceId)
  } catch (e: any) {
    running.value = false
    runStatus.value = 'failed'
    message.error(e?.message || t('flow.edit.resumeFailed'))
  }
}

function onResume() {
  if (runStatus.value === 'paused' && asksOptions.value.length > 0) {
    asksDialogVisible.value = true
    return
  }
  if (!currentLogId.value) return
  running.value = true
  runStatus.value = 'running'
}

function openLogs() {
  if (workflowId.value > 0) logDialogRef.value?.show(workflowId.value)
}

function openCurrentRunLog() {
  if (!currentLogId.value) return
  runLogDialogRef.value?.show(
    currentLogId.value,
    ['running', 'paused'].includes(runStatus.value)
  )
}

async function onSave() {
  if (workflowReadonly.value) return
  const data = editorRef.value?.getData()
  if (!data) return
  await editWorkflow({
    id: workflowId.value,
    data,
  })
  dirty.value = false
  message.success(t('flow.edit.saved'))
}

function openSetting() {
  settingForm.value.name = workflowTitle.value || workflowName.value
  settingOpen.value = true
}

async function saveSetting() {
  if (workflowReadonly.value) return
  const name = settingForm.value.name.trim()
  if (!name) {
    message.warning(t('flow.addModal.nameRequired'))
    return
  }
  const record = await editWorkflow({
    id: workflowId.value,
    title: name,
  })
  workflowName.value = record.title || record.name
  workflowTitle.value = record.title || record.name
  settingForm.value.name = record.title || record.name
  settingOpen.value = false
  message.success(t('flow.edit.saved'))
}

const hasRunHistory = computed(() => currentLogId.value !== null)

const runStatusText = computed(() => {
  switch (runStatus.value) {
    case 'running':
      return t('flow.edit.statusRunning')
    case 'paused':
      return t('flow.edit.statusPaused')
    case 'success':
      return t('flow.edit.statusSuccess')
    case 'failed':
      return t('flow.edit.statusFailed')
    case 'cancelled':
      return t('flow.edit.statusCancelled')
    default:
      return ''
  }
})

const runStatusColor = computed(() => {
  switch (runStatus.value) {
    case 'running':
      return 'text-blue-500'
    case 'paused':
      return 'text-yellow-500'
    case 'success':
      return 'text-green-600'
    case 'failed':
      return 'text-red-500'
    case 'cancelled':
      return 'text-gray-500'
    default:
      return ''
  }
})
</script>

<template>
  <div
    class="h-full flex flex-col bg-white p-3 md:p-4 dark:bg-zinc-900 overflow-hidden"
  >
    <PageHeader back="/claw/workflow" :title="workflowTitle || workflowName">
      <template #action>
        <!-- Run status bar -->
        <div
          v-if="runStatus !== 'idle'"
          class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 border border-gray-100 dark:border-gray-700 rounded px-2 shrink-0 h-8"
        >
          <span v-if="currentLogId" class="text-gray-400 font-mono"
            >#{{ currentLogId }}</span
          >
          <span :class="runStatusColor" class="font-medium">{{
            runStatusText
          }}</span>
          <div
            class="flex flex-col gap-0 text-gray-400 text-[10px] leading-tight"
          >
            <span
              >{{ $t('flow.edit.startTime') }}
              <DatetimeViewer
                :value="
                  runStartTime ? new Date(runStartTime).toISOString() : ''
                "
            /></span>
            <span
              >{{ $t('flow.edit.endTime') }}
              <DatetimeViewer
                v-if="runEndTime"
                :value="new Date(runEndTime).toISOString()"
              /><span v-else>--</span></span
            >
          </div>
        </div>

        <!-- Resume / Restart -->
        <template v-if="runStatus === 'failed' || runStatus === 'paused'">
          <a-tooltip :title="`${t('flow.edit.continueRun')} #${currentLogId}`">
            <a-button class="inline-flex items-center" @click="onResume">
              <PlayCircle class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-tooltip :title="t('flow.edit.restart')">
            <a-button
              type="primary"
              class="inline-flex items-center"
              @click="onRun"
            >
              <RotateCcw class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
        </template>

        <!-- Logs -->
        <a-tooltip v-if="workflowId > 0" :title="t('flow.log.title')">
          <a-button class="inline-flex items-center" @click="openLogs">
            <Clock class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-tooltip v-if="currentLogId" :title="t('flow.runLog.title')">
          <a-button class="inline-flex items-center" @click="openCurrentRunLog">
            <ScrollText class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <!-- Settings -->
        <a-tooltip
          v-if="workflowId > 0 && !workflowReadonly"
          :title="t('flow.edit.setting')"
        >
          <a-button class="inline-flex items-center" @click="openSetting">
            <Settings class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <!-- Save -->
        <a-tooltip v-if="!workflowReadonly" :title="t('flow.edit.save')">
          <a-button
            :disabled="!dirty"
            class="inline-flex items-center"
            @click="onSave"
          >
            <Save class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <!-- Fresh Run (only when has run history) -->
        <a-tooltip
          v-if="hasRunHistory && !workflowReadonly"
          :title="t('flow.edit.freshRun')"
        >
          <a-button class="inline-flex items-center" @click="onFreshRun">
            <RefreshCw class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <!-- Run / Re-run -->
        <a-tooltip
          v-if="!running && !workflowReadonly"
          :title="hasRunHistory ? t('flow.edit.reRun') : t('flow.edit.run')"
        >
          <a-button
            type="primary"
            class="inline-flex items-center"
            @click="onRun"
          >
            <Play class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <!-- Stop -->
        <a-tooltip v-else-if="!workflowReadonly" :title="t('flow.edit.stop')">
          <a-button danger class="inline-flex items-center" @click="onCancel">
            <Square class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
      </template>
    </PageHeader>
    <!-- 主内容 -->
    <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <LoadingState :loading="loading">
        <div
          class="flex-1 relative bg-white border border-gray-200"
          data-testid="workflow-edit-canvas"
        >
          <WorkflowEditor
            ref="editorRef"
            class="absolute inset-0"
            :view-only="workflowReadonly"
            :run-mode="running"
            @change="onEditorChange"
            @run-to-node="onRunToNode"
          />
        </div>
      </LoadingState>
    </div>
    <WorkflowLogDialog
      ref="logDialogRef"
      @view="(id) => logViewDialogRef?.show(id)"
      @logs="(id, active) => runLogDialogRef?.show(id, active)"
    />
    <WorkflowLogViewDialog ref="logViewDialogRef" />
    <WorkflowRunLogDialog ref="runLogDialogRef" />

    <a-modal
      v-model:open="settingOpen"
      :title="$t('flow.edit.setting')"
      width="var(--modal-width-default)"
      @ok="saveSetting"
    >
      <div class="space-y-4 py-2">
        <div>
          <div class="mb-1 text-sm text-gray-500">
            {{ $t('flow.addModal.nameLabel') }}
          </div>
          <a-input
            v-model:value="settingForm.name"
            :placeholder="$t('flow.addModal.namePlaceholder')"
            @press-enter="saveSetting"
          />
        </div>
      </div>
    </a-modal>

    <!-- Asks 节点选择对话框 -->
    <a-modal
      v-model:open="asksDialogVisible"
      :title="$t('flow.edit.asksTitle')"
      :footer="null"
      width="var(--modal-width-default)"
    >
      <div class="flex flex-col gap-2 py-2">
        <a-button
          v-for="opt in asksOptions"
          :key="opt.id"
          size="large"
          class="w-full text-left"
          :type="selectedAskId === opt.id ? 'primary' : 'default'"
          @click="selectedAskId = opt.id"
        >
          {{ opt.label }}
        </a-button>
        <div class="flex justify-end pt-2 border-t border-gray-100 mt-2">
          <a-button
            type="primary"
            :disabled="!selectedAskId"
            @click="onAsksChoice(selectedAskId!)"
          >
            {{ $t('flow.edit.asksConfirm') }}
          </a-button>
        </div>
      </div>
    </a-modal>
  </div>
</template>
