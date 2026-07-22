<template>
  <div
    v-bind="$attrs"
    data-testid="agent-chat-tool-card"
    class="rounded-lg border border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-800/60 overflow-hidden"
  >
    <div class="flex items-center gap-2.5 px-3 py-2 min-w-0">
      <div class="shrink-0">
        <Loader2
          v-if="stage.status === 'running'"
          class="w-4 h-4 text-blue-500 animate-spin"
          aria-hidden="true"
        />
        <CheckCircle2
          v-else-if="stage.status === 'success'"
          class="w-4 h-4 text-emerald-500"
          aria-hidden="true"
        />
        <XCircle v-else class="w-4 h-4 text-red-500" aria-hidden="true" />
      </div>
      <Wrench class="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
      <span
        class="font-mono text-sm text-slate-700 dark:text-slate-200 truncate shrink-0 max-w-[14rem]"
      >
        {{ toolDisplayName }}
      </span>
      <span
        class="shrink-0 text-[11px] px-1.5 py-0.5 rounded border"
        :class="statusClass"
      >
        {{ statusText }}
      </span>
      <span
        v-if="paramsPreview"
        class="flex-1 min-w-0 font-mono text-xs text-slate-500 dark:text-slate-400 truncate"
      >
        {{ paramsPreview }}
      </span>
      <span v-else class="flex-1 min-w-0" />
      <a-tooltip v-if="hasDetail" :title="$t('agentChat.stageDetail')">
        <a-button
          data-testid="agent-chat-tool-detail"
          type="text"
          class="inline-flex items-center shrink-0"
          @click.stop="openDetailModal('info')"
        >
          <Eye class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </a-tooltip>
    </div>
  </div>

  <a-modal
    v-if="hasDetail"
    :open="showDetail"
    :title="$t('agentChat.stageDetailTitle')"
    width="var(--modal-width-large)"
    :footer="null"
    @cancel="showDetail = false"
  >
    <a-tabs v-model:active-key="activeTab" @change="handleTabChange">
      <a-tab-pane key="info" :tab="$t('agentChat.callInfo')">
        <div class="space-y-3 text-sm">
          <div class="flex items-center gap-3">
            <span
              class="font-mono text-blue-600 dark:text-blue-400 flex-1 truncate"
              >{{ toolDisplayName }}</span
            >
            <span :class="statusTextClass">{{ statusText }}</span>
          </div>

          <div v-if="detailParams">
            <div class="text-gray-500 dark:text-gray-400 mb-1">
              {{ $t('agentChat.callParams') }}
            </div>
            <CodeViewer :content="detailParams" lang="json" />
          </div>

          <div v-if="displayResult">
            <div class="text-gray-500 dark:text-gray-400 mb-1">
              {{ $t('agentChat.callResult') }}
            </div>
            <CodeEditor
              :model-value="displayResult"
              language="json"
              :auto-height="true"
            />
          </div>
        </div>
      </a-tab-pane>

      <a-tab-pane key="process" :tab="$t('agentChat.processTitle')">
        <div
          class="h-[55vh] overflow-auto rounded border border-gray-200 bg-gray-50 p-2 dark:border-gray-700 dark:bg-gray-900"
        >
          <div
            v-if="logLoading"
            class="flex h-full items-center justify-center"
          >
            <a-spin />
          </div>
          <div v-else-if="processItems.length > 0" class="space-y-1">
            <div
              v-for="item in processItems"
              :key="item.id"
              role="button"
              tabindex="0"
              class="grid grid-cols-[1.25rem_5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded bg-white px-2 py-1.5 text-xs transition-colors hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400 dark:bg-gray-800 dark:hover:bg-gray-700"
              @click="openProcessDetail(item)"
              @keydown.enter.prevent="openProcessDetail(item)"
            >
              <span class="shrink-0">
                <CheckCircle2
                  v-if="item.status === 'success'"
                  class="w-3.5 h-3.5 text-emerald-500"
                  aria-hidden="true"
                />
                <XCircle
                  v-else-if="item.status === 'error'"
                  class="w-3.5 h-3.5 text-red-500"
                  aria-hidden="true"
                />
                <Loader2
                  v-else
                  class="w-3.5 h-3.5 text-blue-500 animate-spin"
                  aria-hidden="true"
                />
              </span>
              <span class="font-medium text-gray-700 dark:text-gray-200">
                {{ item.title }}
              </span>
              <span class="min-w-0 truncate font-mono text-gray-500">
                {{ item.paramsPreview || '-' }}
              </span>
              <span class="min-w-0 truncate font-mono text-gray-400">
                {{ item.resultPreview || '-' }}
              </span>
            </div>
          </div>
          <div
            v-else
            class="flex h-full items-center justify-center text-sm text-gray-400"
          >
            {{ $t('agentChat.noProcess') }}
          </div>
        </div>
      </a-tab-pane>

      <a-tab-pane key="log" :tab="$t('agentChat.toolLogTitle')">
        <div
          class="h-[55vh] overflow-auto rounded border border-gray-200 bg-gray-950 p-3 dark:border-gray-700"
        >
          <div
            v-if="logLoading"
            class="flex h-full items-center justify-center"
          >
            <a-spin />
          </div>
          <pre
            v-else-if="logText"
            class="text-xs leading-relaxed text-gray-100 whitespace-pre-wrap break-words"
            >{{ logText }}</pre
          >
          <div
            v-else
            class="flex h-full items-center justify-center text-sm text-gray-400"
          >
            {{ $t('agentChat.noLogs') }}
          </div>
        </div>
      </a-tab-pane>
    </a-tabs>
  </a-modal>

  <a-modal
    :open="!!processDetail"
    :title="$t('agentChat.processDetailTitle')"
    width="var(--modal-width-large)"
    :footer="null"
    @cancel="processDetail = null"
  >
    <div v-if="processDetail" class="space-y-3 text-sm">
      <div class="flex items-center gap-2">
        <span class="font-medium text-gray-700 dark:text-gray-200">
          {{ processDetail.title }}
        </span>
        <span class="font-mono text-xs text-gray-400">
          #{{ processDetail.rpcIds.join(', #') }}
        </span>
      </div>
      <div>
        <div class="mb-1 text-gray-500 dark:text-gray-400">
          {{ $t('agentChat.processParams') }}
        </div>
        <CodeViewer :content="processParamsDetail" lang="json" />
      </div>
      <div>
        <div class="mb-1 text-gray-500 dark:text-gray-400">
          {{ $t('agentChat.processResult') }}
        </div>
        <CodeEditor
          :model-value="processResultDetail"
          language="json"
          :auto-height="true"
        />
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import CheckCircle2 from '~icons/lucide/check-circle-2'
import Eye from '~icons/lucide/eye'
import Loader2 from '~icons/lucide/loader-2'
import Wrench from '~icons/lucide/wrench'
import XCircle from '~icons/lucide/x-circle'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { safeJsonParse } from '@/utils/utils'
import CodeViewer from '../../CodeViewer.vue'
import CodeEditor from '../../CodeEditor.vue'
import type { MessageStage } from '../types'
import type { ToolLogItem } from './ToolLogModal.vue'

defineOptions({ inheritAttrs: false })

interface ToolProcessItem {
  id: string
  type: 'command' | 'fileRead' | 'fileWrite' | 'other'
  title: string
  status: 'running' | 'success' | 'error'
  paramsPreview: string
  resultPreview: string
  paramsDetail: unknown
  resultDetail: unknown
  rpcIds: Array<string | number>
}

const props = defineProps<{
  stage: MessageStage
  meta?: Record<string, any>
  fetchLogs?: (toolCallId: string) => Promise<{
    items: ToolLogItem[]
    process?: ToolProcessItem[]
    status?: string
    durationMs?: number
  }>
}>()

const { t } = useI18n()
const showDetail = ref(false)
const activeTab = ref('info')
const logLoading = ref(false)
const logItems = ref<ToolLogItem[]>([])
const processItems = ref<ToolProcessItem[]>([])
const processDetail = ref<ToolProcessItem | null>(null)

const hasDetail = computed(() => {
  return !!(
    props.meta?.toolName ||
    props.meta?.detail ||
    props.stage.success ||
    props.stage.error
  )
})

const toolDisplayName = computed(() => {
  return props.meta?.label || props.meta?.toolName || props.stage.title
})

const detailParams = computed(() => {
  if (!props.meta?.detail) return ''
  try {
    const parsed = safeJsonParse(props.meta.detail, {})
    return JSON.stringify(parsed, null, 2)
  } catch {
    return String(props.meta.detail)
  }
})

const displayResult = computed(() => {
  const raw = props.stage.success || props.stage.error || ''
  if (!raw) return ''
  try {
    const parsed = safeJsonParse(raw, null)
    if (parsed !== null) return JSON.stringify(parsed, null, 2)
  } catch {
    // fall through
  }
  // Wrap non-JSON content in a structured JSON format
  return JSON.stringify(
    {
      type: props.stage.status === 'error' ? 'error' : 'text',
      content: raw,
    },
    null,
    2
  )
})

const paramsPreview = computed(() => {
  if (!detailParams.value) return ''
  const oneLine = detailParams.value.replace(/\s+/g, ' ').trim()
  return oneLine.length > 80 ? `${oneLine.slice(0, 80)}...` : oneLine
})

const logText = computed(() => {
  return logItems.value
    .map((item) => {
      if (item.type === 'action') {
        const status = item.status ? `[${item.status}] ` : ''
        const content = item.content ? ` ${item.content}` : ''
        return `${status}${item.title ?? ''}${content}`.trim()
      }
      return item.content
    })
    .filter(Boolean)
    .join('\n')
})

const processParamsDetail = computed(() => {
  return JSON.stringify(processDetail.value?.paramsDetail ?? {}, null, 2)
})

const processResultDetail = computed(() => {
  return JSON.stringify(processDetail.value?.resultDetail ?? {}, null, 2)
})

const statusText = computed(() => {
  if (props.stage.status === 'success') return t('agentChat.statusSuccess')
  if (props.stage.status === 'error') return t('agentChat.statusError')
  return t('agentChat.statusRunning')
})

const statusTextClass = computed(() => {
  if (props.stage.status === 'success') {
    return 'text-emerald-600 dark:text-emerald-400'
  }
  if (props.stage.status === 'error') {
    return 'text-red-500 dark:text-red-400'
  }
  return 'text-blue-500 dark:text-blue-400'
})

const statusClass = computed(() => {
  if (props.stage.status === 'success') {
    return 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300'
  }
  if (props.stage.status === 'error') {
    return 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'
  }
  return 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-900/20 dark:border-blue-800 dark:text-blue-300'
})

function openDetailModal(tab: string) {
  activeTab.value = tab
  showDetail.value = true
  if (tab === 'log' || tab === 'process') void loadLogs()
}

function handleTabChange(key: string | number) {
  if (key === 'log' || key === 'process') void loadLogs()
}

function openProcessDetail(item: ToolProcessItem) {
  processDetail.value = item
}

async function loadLogs() {
  if (!props.fetchLogs || !props.meta?.toolCallId) return
  if (
    logLoading.value ||
    logItems.value.length > 0 ||
    processItems.value.length > 0
  )
    return
  logLoading.value = true
  logItems.value = []
  processItems.value = []
  try {
    const result = await props.fetchLogs(props.meta.toolCallId)
    logItems.value = result.items
    processItems.value = result.process ?? []
  } catch {
    logItems.value = [{ type: 'text', content: t('agentChat.loadLogFailed') }]
  } finally {
    logLoading.value = false
  }
}
</script>
