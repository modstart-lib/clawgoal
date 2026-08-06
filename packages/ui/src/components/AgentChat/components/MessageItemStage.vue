<template>
  <AgentTraceRow v-bind="$attrs" :expandable="hasDetail">
    <template #icon>
      <div>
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
    </template>
    <template #main>
      <div class="flex-1 min-w-0 flex items-center gap-2">
        <span
          class="text-xs font-medium text-gray-700 dark:text-gray-300 truncate shrink-0 max-w-[16rem]"
        >
          {{ stage.title }}
        </span>
        <span
          v-if="stage.status === 'success' && stage.success"
          class="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400"
        >
          {{
            stage.success.length > 120
              ? stage.success.slice(0, 120) + '…'
              : stage.success
          }}
        </span>
        <span
          v-if="stage.status === 'error' && stage.error"
          class="min-w-0 truncate text-xs text-red-500 dark:text-red-400"
        >
          {{ stage.error }}
        </span>
      </div>
    </template>
    <template #detail>
      <div
        v-if="stage.status === 'success' && stage.success"
        class="break-words text-gray-500 dark:text-gray-400"
      >
        {{ stage.success }}
      </div>
      <div
        v-if="stage.status === 'error' && stage.error"
        class="break-words text-red-500 dark:text-red-400"
      >
        {{ stage.error }}
      </div>
      <a-button
        v-if="meta?.toolCallId"
        type="text"
        class="mt-2 inline-flex items-center !h-6 px-1"
        @click.stop="showDetail = true"
      >
        {{ $t('agentChat.stageDetail') }}
      </a-button>
    </template>
  </AgentTraceRow>

  <MessageItemStageDetailModal
    v-if="hasDetail"
    v-model:open="showDetail"
    :stage="stage"
    :meta="meta"
    :fetch-logs="fetchLogs"
  />
</template>

<script setup lang="ts">
import CheckCircle2 from '~icons/lucide/check-circle-2'
import Loader2 from '~icons/lucide/loader-2'
import XCircle from '~icons/lucide/x-circle'
import { computed, ref } from 'vue'
import type { MessageStage } from '../types'
import AgentTraceRow from './AgentTraceRow.vue'
import MessageItemStageDetailModal from './MessageItemStageDetailModal.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  stage: MessageStage
  meta?: Record<string, any>
  /** 获取工具日志的函数，由外部（claw）注入 */
  fetchLogs?: (toolCallId: string) => Promise<{
    items: any[]
    process?: any[]
    status?: string
    durationMs?: number
  }>
}>()

const showDetail = ref(false)

const hasDetail = computed(() => {
  return !!(
    props.meta?.toolName ||
    props.meta?.detail ||
    props.stage.success ||
    props.stage.error
  )
})
</script>
