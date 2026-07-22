<script setup lang="ts">
import { ref, computed, onBeforeUnmount } from 'vue'
import type { WorkflowLog } from './api/workflowLog'
import { listWorkflowLogs, deleteWorkflowLog } from './api/workflowLog'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import {
  RefreshCw,
  Eye,
  Trash2,
  MoreHorizontal,
  ScrollText,
} from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import type { Dayjs } from 'dayjs'
import { copyText } from '@/utils/utils'

const { t } = useI18n()

const visible = ref(false)
const logs = ref<WorkflowLog[]>([])
const loading = ref(false)
const workflowId = ref(0)
const statusFilter = ref('')
const dateRange = ref<[Dayjs, Dayjs] | null>(null)

const emit = defineEmits<{
  view: [logId: number]
  logs: [logId: number, active: boolean]
}>()

const hasRunning = computed(() =>
  logs.value.some((l) => l.status === 'running')
)
let pollTimer: ReturnType<typeof setInterval> | null = null

function startPoll() {
  stopPoll()
  pollTimer = setInterval(() => {
    if (hasRunning.value) load()
    else stopPoll()
  }, 3000)
}

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

onBeforeUnmount(() => stopPoll())

async function load() {
  loading.value = true
  try {
    const filters: Record<string, string> = {}
    if (statusFilter.value) filters.status = statusFilter.value
    if (dateRange.value) {
      filters.dateStart = dateRange.value[0].format('YYYY-MM-DD')
      filters.dateEnd = dateRange.value[1].format('YYYY-MM-DD')
    }
    logs.value = await listWorkflowLogs(workflowId.value, filters)
    if (hasRunning.value) startPoll()
    else stopPoll()
  } finally {
    loading.value = false
  }
}

async function show(id: number) {
  workflowId.value = id
  visible.value = true
  statusFilter.value = ''
  dateRange.value = null
  stopPoll()
  await load()
}

const statusColorMap: Record<string, string> = {
  running: 'processing',
  success: 'success',
  failed: 'error',
  cancelled: 'default',
  paused: 'warning',
}

const statusLabelMap = computed<Record<string, string>>(() => ({
  running: t('flow.status.running'),
  success: t('flow.status.success'),
  failed: t('flow.status.failed'),
  cancelled: t('flow.status.cancelled'),
  paused: t('flow.status.paused'),
}))

const statusOptions = computed(() => [
  { value: '', label: t('flow.log.filterAll') },
  { value: 'running', label: t('flow.status.running') },
  { value: 'success', label: t('flow.status.success') },
  { value: 'failed', label: t('flow.status.failed') },
  { value: 'cancelled', label: t('flow.status.cancelled') },
  { value: 'paused', label: t('flow.status.paused') },
])

async function onDelete(log: WorkflowLog) {
  await deleteWorkflowLog(log.id)
  message.success(t('flow.deleteSuccess'))
  await load()
}

function copyLogId(id: number) {
  copyText(String(id), t('flow.copied'))
}

function logBadgeStatus(
  status: string
): 'processing' | 'success' | 'error' | 'default' | 'warning' {
  const map: Record<
    string,
    'processing' | 'success' | 'error' | 'default' | 'warning'
  > = {
    running: 'processing',
    success: 'success',
    failed: 'error',
    cancelled: 'default',
    paused: 'warning',
  }
  return map[status] ?? 'default'
}

defineExpose({ show })
</script>

<template>
  <a-modal
    v-model:open="visible"
    :title="$t('flow.log.title')"
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
  >
    <div class="flex items-center gap-2 mb-3">
      <!-- 左侧筛选 -->
      <a-select
        v-model:value="statusFilter"
        :options="statusOptions"
        style="width: 120px"
        @change="load"
      />
      <a-range-picker
        v-model:value="dateRange"
        :placeholder="[$t('flow.log.dateStart'), $t('flow.log.dateEnd')]"
        @change="load"
      />
      <!-- 右侧刷新 -->
      <div class="flex-1" />
      <a-button class="inline-flex items-center" @click="load">
        <RefreshCw class="w-4 h-4" aria-hidden="true" />
      </a-button>
    </div>
    <a-spin :spinning="loading">
      <div
        v-if="logs.length === 0 && !loading"
        class="py-8 text-center text-gray-400"
      >
        {{ $t('flow.log.empty') }}
      </div>
      <div class="grid grid-cols-1 gap-2">
        <div
          v-for="log in logs"
          :key="log.id"
          class="group flex flex-col bg-white rounded-xl border border-gray-200 hover:shadow-md transition-all duration-200"
        >
          <!-- 第一行：状态 + 名称 -->
          <div class="flex items-center justify-between px-4 pt-3 pb-1 gap-3">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <a-badge :status="logBadgeStatus(log.status)" />
              <span class="text-sm font-medium truncate"
                >#{{ log.seqId }} {{ log.name }}</span
              >
            </div>
            <a-tag
              :color="statusColorMap[log.status]"
              class="!mr-0 shrink-0 text-xs"
              >{{ statusLabelMap[log.status] }}</a-tag
            >
          </div>
          <!-- 最后一行 -->
          <div
            class="px-4 pb-3 flex items-center justify-between shrink-0 text-xs mt-1"
          >
            <div
              class="flex items-center gap-2 overflow-hidden flex-1 mr-2 text-gray-400"
            >
              <a-tooltip :title="$t('flow.copyIdTooltip')">
                <span
                  class="font-mono cursor-pointer hover:text-gray-600 bg-gray-50 px-1.5 py-0.5 rounded border border-gray-200 transition-colors shrink-0"
                  @click="copyLogId(log.id)"
                  >#{{ log.id }}</span
                >
              </a-tooltip>
              <DatetimeViewer :value="log.createdAt" class="truncate" />
              <span v-if="log.statusMsg" class="text-red-400 truncate">{{
                log.statusMsg
              }}</span>
            </div>
            <div class="flex items-center shrink-0 gap-1">
              <a-button
                type="text"
                class="inline-flex items-center px-2"
                @click="emit('view', log.id)"
              >
                <div class="inline-flex items-center gap-1 text-gray-600">
                  <Eye class="w-3.5 h-3.5" aria-hidden="true" />{{
                    $t('flow.view')
                  }}
                </div>
              </a-button>
              <a-tooltip :title="$t('flow.runLog.title')">
                <a-button
                  type="text"
                  class="inline-flex items-center px-2"
                  @click="
                    emit(
                      'logs',
                      log.id,
                      ['running', 'paused'].includes(log.status)
                    )
                  "
                >
                  <ScrollText class="w-3.5 h-3.5 text-gray-600" />
                </a-button>
              </a-tooltip>
              <a-dropdown :trigger="['hover']" placement="bottomRight">
                <a-button type="text" class="inline-flex items-center px-2">
                  <MoreHorizontal
                    class="w-4 h-4 text-gray-500"
                    aria-hidden="true"
                  />
                </a-button>
                <template #overlay>
                  <a-menu>
                    <a-menu-item class="!text-red-500" @click="onDelete(log)">
                      <div class="flex items-center gap-2">
                        <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />{{
                          $t('flow.delete')
                        }}
                      </div>
                    </a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
            </div>
          </div>
        </div>
      </div>
    </a-spin>
  </a-modal>
</template>
