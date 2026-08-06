<template>
  <AgentTraceRow
    v-bind="$attrs"
    test-id="agent-chat-tool-card"
    :expandable="hasDetail"
    @row-click="loadLogs"
  >
    <template #icon>
      <component
        :is="toolIcon"
        class="w-4 h-4 text-slate-400 shrink-0"
        aria-hidden="true"
      />
    </template>
    <template #main>
      <span
        data-testid="agent-chat-tool-name"
        class="font-mono text-sm truncate shrink-0 max-w-[16rem] text-slate-700 dark:text-slate-200"
      >
        {{ toolDisplayName }}
      </span>
      <span
        data-testid="agent-chat-tool-status"
        class="shrink-0 text-[11px] px-1 py-0 rounded border"
        :class="statusClass"
      >
        {{ statusText }}
      </span>
    </template>
    <template #detail>
      <div class="space-y-2">
        <div v-if="detailParams" class="min-w-0">
          <div class="mb-1 text-slate-500 dark:text-slate-400">
            {{ t('agentChat.callParams') }}
          </div>
          <pre
            class="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded bg-white p-2 font-mono text-slate-600 dark:bg-slate-950 dark:text-slate-300"
            >{{ detailParams }}</pre
          >
        </div>

        <div v-if="logLoading" class="py-2 text-xs text-slate-400">
          <a-spin size="small" />
        </div>
        <div v-else-if="processItems.length > 0" class="min-w-0">
          <div class="mb-1 text-slate-500 dark:text-slate-400">
            {{ t('agentChat.processTitle') }}
          </div>
          <div
            v-for="item in processItems"
            :key="item.id"
            class="flex min-w-0 items-center gap-1.5 border-b border-slate-100 py-1 last:border-b-0 dark:border-slate-800"
          >
            <component
              :is="processIcon(item.type)"
              class="w-3.5 h-3.5 shrink-0 text-slate-400"
              aria-hidden="true"
            />
            <span
              class="shrink-0 text-[11px] px-1 py-0 rounded border"
              :class="processStatusClass(item.status)"
            >
              {{ processStatusText(item.status) }}
            </span>
            <span class="shrink-0 text-xs text-slate-700 dark:text-slate-200">
              {{ item.title }}
            </span>
            <span
              class="min-w-0 truncate font-mono text-xs text-slate-500 dark:text-slate-400"
            >
              {{ item.paramsPreview || item.resultPreview }}
            </span>
          </div>
        </div>

        <div v-if="displayResult" class="min-w-0">
          <div class="mb-1 text-slate-500 dark:text-slate-400">
            {{ t('agentChat.callResult') }}
          </div>
          <pre
            class="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded bg-white p-2 font-mono text-slate-600 dark:bg-slate-950 dark:text-slate-300"
            >{{ displayResult }}</pre
          >
        </div>
      </div>
    </template>
  </AgentTraceRow>
</template>

<script setup lang="ts">
import Code2 from '~icons/lucide/code-2'
import FileText from '~icons/lucide/file-text'
import SquareTerminal from '~icons/lucide/square-terminal'
import Wrench from '~icons/lucide/wrench'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { safeJsonParse } from '@/utils/utils'
import type { MessageStage } from '../types'
import AgentTraceRow from './AgentTraceRow.vue'
import type { ToolLogItem } from './ToolLogModal.vue'

defineOptions({ inheritAttrs: false })

type ProcessItem = {
  id: string
  type: 'command' | 'fileRead' | 'fileWrite' | 'other'
  title: string
  status: 'running' | 'success' | 'error'
  paramsPreview: string
  resultPreview: string
}

const props = defineProps<{
  stage: MessageStage
  meta?: Record<string, any>
  fetchLogs?: (toolCallId: string) => Promise<{
    items: ToolLogItem[]
    process?: ProcessItem[]
    status?: string
    durationMs?: number
  }>
}>()

const { t } = useI18n()
const logLoading = ref(false)
const logsLoaded = ref(false)
const processItems = ref<ProcessItem[]>([])

const toolName = computed(() => props.meta?.toolName || props.stage.title)

const hasDetail = computed(() => {
  return !!(
    props.meta?.toolName ||
    props.meta?.detail ||
    props.stage.success ||
    props.stage.error ||
    (props.meta?.toolCallId && props.fetchLogs)
  )
})

const toolDisplayName = computed(() => {
  return props.meta?.label || props.meta?.toolName || props.stage.title
})

const toolIcon = computed(() => {
  if (toolName.value === 'workspace_host_execute') return SquareTerminal
  if (toolName.value === 'workflow_execute') return Code2
  return Wrench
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
  return JSON.stringify(
    {
      type: props.stage.status === 'error' ? 'error' : 'text',
      content: raw,
    },
    null,
    2
  )
})

const statusText = computed(() => processStatusText(props.stage.status))

const statusClass = computed(() => processStatusClass(props.stage.status))

function processIcon(type: ProcessItem['type']) {
  if (type === 'command') return SquareTerminal
  if (type === 'fileRead' || type === 'fileWrite') return FileText
  return Wrench
}

function processStatusText(status: string) {
  if (status === 'success') return t('agentChat.statusSuccess')
  if (status === 'error') return t('agentChat.statusError')
  return t('agentChat.statusRunning')
}

function processStatusClass(status: string) {
  if (status === 'success') {
    return 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300'
  }
  if (status === 'error') {
    return 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'
  }
  return 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-900/20 dark:border-blue-800 dark:text-blue-300'
}

async function loadLogs() {
  if (logsLoaded.value || logLoading.value) return
  if (!props.fetchLogs || !props.meta?.toolCallId) return
  logLoading.value = true
  try {
    const result = await props.fetchLogs(String(props.meta.toolCallId))
    processItems.value = result.process ?? []
    logsLoaded.value = true
  } finally {
    logLoading.value = false
  }
}
</script>
