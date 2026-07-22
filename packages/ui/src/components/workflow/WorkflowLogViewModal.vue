<script lang="ts">
export interface WorkflowLogViewData {
  id: number
  name: string
  seqId: number
  status: 'running' | 'success' | 'failed' | 'cancelled' | 'paused'
  statusMsg?: string
  createdAt: string
  data?: Record<string, any>
}

export interface WorkflowLogViewEvent {
  type:
    | 'nodeStart'
    | 'nodeStatusChange'
    | 'nodeFinish'
    | 'workflowStatusChange'
    | 'workflowFinish'
    | 'workflowLog'
  logId?: number
  nodeId?: string
  status?: string
  statusMsg?: string
  success?: boolean
  nodeData?: any
}

export interface WorkflowLogViewWs {
  subscribe: (logId: number) => void
  unsubscribe: (logId: number) => void
  onEvent: (
    logId: number,
    handler: (event: WorkflowLogViewEvent) => void
  ) => () => void
}
</script>

<script setup lang="ts">
import { message } from 'ant-design-vue'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ScrollText from '~icons/lucide/scroll-text'
import ZoomIn from '~icons/lucide/zoom-in'
import ZoomOut from '~icons/lucide/zoom-out'
import Maximize2 from '~icons/lucide/maximize-2'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import LiveLogViewer from '@/components/LiveLogViewer.vue'
import { pushAsksHandler } from '@/composables/asksActionBus'
import { useAuth } from '@/composables/auth'
import WorkflowEditor from './editor/WorkflowEditor.vue'

const props = defineProps<{
  getLog: (logId: number) => Promise<WorkflowLogViewData>
  fetchLogContent: (
    logId: number,
    startOffset: number
  ) => Promise<{ content: string; done: boolean; total: number }>
  resumeWorkflow?: (logId: number, choice: string) => Promise<unknown>
  createWs?: (token?: string) => WorkflowLogViewWs
  allowAsksAction?: boolean
}>()

const { t } = useI18n()
const auth = useAuth()

const visible = ref(false)
const loading = ref(false)
const log = ref<WorkflowLogViewData | null>(null)
const editorRef = ref<InstanceType<typeof WorkflowEditor> | null>(null)
const liveStatus = ref<'running' | 'success' | 'failed' | null>(null)
const logViewerKey = ref(0)
const asksDialogVisible = ref(false)
const asksOptions = ref<Array<{ id: string; label: string }>>([])
const selectedAskId = ref<string | null>(null)

watch(asksDialogVisible, (v) => {
  if (v) selectedAskId.value = null
})
const logModalVisible = ref(false)

let unsubFn: (() => void) | null = null
let unregisterAsksHandler: (() => void) | null = null
let activeWs: WorkflowLogViewWs | null = null
let activeLogId: number | null = null

function cleanupWs() {
  unsubFn?.()
  unsubFn = null
  unregisterAsksHandler?.()
  unregisterAsksHandler = null
  if (activeLogId) activeWs?.unsubscribe(activeLogId)
  activeLogId = null
  activeWs = null
}

function normalizeWorkflowLogData(data: Record<string, any>) {
  if (Array.isArray(data.nodes) && Array.isArray(data.edges)) return data
  const candidates = [
    data.workflowData,
    data.workflow,
    data.data,
    data.state?.workflowData,
    data.state?.workflow,
    data.state?.data,
    ...(Array.isArray(data.state?.runs)
      ? data.state.runs
          .slice()
          .reverse()
          .map((item: any) => item?.data)
      : []),
  ]
  const found = candidates.find(
    (item) => Array.isArray(item?.nodes) && Array.isArray(item?.edges)
  )
  if (found) {
    return {
      ...found,
      state: data.state,
    }
  }
  return { nodes: [], edges: [], state: data.state }
}

async function tryRenderData() {
  if (!log.value?.data || !editorRef.value) return
  const data = normalizeWorkflowLogData(log.value.data)
  editorRef.value.setData(data)
  if (log.value.status === 'running' || log.value.status === 'paused') {
    setTimeout(() => editorRef.value?.enterRunMode(), 350)
  }
}

function restoreAsksOptions() {
  if (props.allowAsksAction === false) return
  if (log.value?.status !== 'paused') return
  const nodes = (log.value.data?.nodes || []) as any[]
  const asksNode = nodes.find(
    (n: any) => n.type === 'Asks' && n.properties?.status === 'pause'
  )
  if (asksNode) asksOptions.value = asksNode.properties?.runData?.options || []
}

function subscribeRealtime(logId: number) {
  if (!props.createWs) return
  activeWs = props.createWs(auth.token || undefined)
  activeWs.subscribe(logId)
  activeLogId = logId

  unregisterAsksHandler = pushAsksHandler(() => {
    if (props.allowAsksAction === false) return
    if (log.value?.status === 'paused' && asksOptions.value.length > 0) {
      asksDialogVisible.value = true
    }
  })

  unsubFn = activeWs.onEvent(logId, (event) => {
    if (!editorRef.value) return
    if (event.type === 'nodeStatusChange') {
      editorRef.value.setNodeStatus(
        event.nodeId!,
        event.status!,
        event.statusMsg,
        event.nodeData
      )
      if (event.status === 'pause' && event.nodeData?.type === 'Asks') {
        asksOptions.value = event.nodeData.runData?.options || []
      }
    } else if (event.type === 'nodeStart') {
      editorRef.value.setNodeStatus(event.nodeId!, 'running')
    } else if (event.type === 'workflowStatusChange') {
      if (event.status === 'pause') {
        liveStatus.value = null
        if (log.value) log.value = { ...log.value, status: 'paused' }
        if (props.allowAsksAction !== false && asksOptions.value.length > 0) {
          asksDialogVisible.value = true
        }
      } else if (event.status === 'running') {
        if (log.value) log.value = { ...log.value, status: 'running' }
        asksDialogVisible.value = false
      } else if (event.status === 'cancelled') {
        if (log.value) log.value = { ...log.value, status: 'cancelled' }
        activeWs?.unsubscribe(logId)
        activeLogId = null
      }
    } else if (event.type === 'workflowFinish') {
      liveStatus.value = event.success ? 'success' : 'failed'
      if (log.value) log.value = { ...log.value, status: liveStatus.value }
      activeWs?.unsubscribe(logId)
      activeLogId = null
    }
  })
}

watch(
  () => log.value?.id,
  async (logId) => {
    if (!logId || !log.value) return
    liveStatus.value = null
    cleanupWs()
    await nextTick()
    tryRenderData()
    restoreAsksOptions()
    if (log.value.status === 'running' || log.value.status === 'paused') {
      subscribeRealtime(logId)
    }
  }
)

watch(
  () => visible.value,
  (v) => {
    if (!v) cleanupWs()
  }
)

function fetchLog(startOffset: number) {
  if (!log.value?.id) {
    return Promise.resolve({ content: '', done: true, total: 0 })
  }
  return props.fetchLogContent(log.value.id, startOffset)
}

async function onAsksChoice(choiceId: string) {
  if (props.allowAsksAction === false) return
  asksDialogVisible.value = false
  asksOptions.value = []
  selectedAskId.value = null
  if (!log.value?.id || !props.resumeWorkflow) return
  try {
    log.value = { ...log.value, status: 'running' }
    await props.resumeWorkflow(log.value.id, choiceId)
  } catch (e: any) {
    message.error(e?.message || t('flow.edit.resumeFailed'))
    if (log.value) log.value = { ...log.value, status: 'paused' }
  }
}

async function show(logId: number) {
  log.value = null
  liveStatus.value = null
  asksOptions.value = []
  logModalVisible.value = false
  cleanupWs()
  visible.value = true
  loading.value = true
  try {
    log.value = await props.getLog(logId)
    logViewerKey.value = Date.now()
  } finally {
    loading.value = false
  }
}

onBeforeUnmount(() => cleanupWs())

const statusBadgeMap: Record<
  string,
  'success' | 'error' | 'processing' | 'default' | 'warning'
> = {
  success: 'success',
  failed: 'error',
  running: 'processing',
  cancelled: 'default',
  paused: 'warning',
}

defineExpose({ show })
</script>

<template>
  <a-modal
    v-model:open="visible"
    :title="
      log
        ? `${$t('flow.logView.title')} #${log.seqId} · ${log.name}`
        : $t('flow.logView.title')
    "
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ padding: '0', overflow: 'hidden' }"
  >
    <div class="h-[80vh] flex flex-col relative">
      <div
        v-if="loading"
        class="absolute inset-0 z-10 flex items-center justify-center bg-white/85"
      >
        <a-spin />
      </div>

      <div
        v-if="log"
        class="flex items-center gap-3 px-4 py-2 bg-gray-50 border-b border-gray-200 text-sm shrink-0"
      >
        <a-badge
          :status="statusBadgeMap[log.status] ?? 'default'"
          :text="
            log.status === 'success'
              ? $t('flow.logView.statusSuccess')
              : log.status === 'failed'
                ? $t('flow.logView.statusFailed')
                : log.status === 'running'
                  ? $t('flow.logView.statusRunning')
                  : log.status === 'paused'
                    ? $t('flow.logView.statusPaused')
                    : $t('flow.logView.statusCancelled')
          "
        />
        <a-spin
          v-if="log.status === 'running'"
          :indicator="undefined"
          size="small"
          class="ml-1"
        />
        <span v-if="log.statusMsg" class="text-red-500 text-xs">{{
          log.statusMsg
        }}</span>
        <span class="text-gray-400 text-xs ml-auto">
          <DatetimeViewer :value="log.createdAt" />
        </span>
      </div>

      <div v-if="log" class="min-h-0 flex-1 relative overflow-hidden">
        <WorkflowEditor
          ref="editorRef"
          :view-only="true"
          :run-mode="log.status === 'running' || log.status === 'paused'"
          hide-toolbar
          class="absolute inset-0"
        />

        <div
          class="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
        >
          <a-tooltip :title="$t('workflowEditor.zoomOut')">
            <a-button
              size="small"
              class="inline-flex items-center"
              @click="editorRef?.zoomOut?.()"
            >
              <ZoomOut class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-tooltip :title="$t('workflowEditor.resetZoom')">
            <span
              class="px-1 text-xs text-gray-600 cursor-pointer select-none"
              @click="editorRef?.resetZoom?.()"
            >
              100%
            </span>
          </a-tooltip>
          <a-tooltip :title="$t('workflowEditor.zoomIn')">
            <a-button
              size="small"
              class="inline-flex items-center"
              @click="editorRef?.zoomIn?.()"
            >
              <ZoomIn class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-tooltip :title="$t('workflowEditor.fitView')">
            <a-button
              size="small"
              class="inline-flex items-center"
              @click="editorRef?.fitView?.()"
            >
              <Maximize2 class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>

          <div class="w-px h-5 bg-gray-200" />

          <a-tooltip :title="$t('flow.runLog.title')">
            <a-button
              size="small"
              class="inline-flex items-center"
              @click="logModalVisible = true"
            >
              <ScrollText class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
        </div>
      </div>

      <div
        v-else-if="!loading"
        class="flex flex-1 items-center justify-center text-gray-400"
      >
        {{ $t('flow.logView.empty') }}
      </div>
    </div>
  </a-modal>

  <a-modal
    v-model:open="logModalVisible"
    :title="$t('flow.runLog.title')"
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ padding: '12px' }"
    @after-open="logViewerKey = Date.now()"
  >
    <LiveLogViewer
      :key="logViewerKey"
      :fetch-fn="fetchLog"
      :active="!!(log && log.status === 'running')"
      max-height="70vh"
      :placeholder="$t('flow.runLog.empty')"
    />
  </a-modal>

  <a-modal
    v-if="allowAsksAction !== false"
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
</template>
