<template>
  <AgentTraceRow
    v-bind="$attrs"
    test-id="agent-chat-workflow-card"
    :expandable="true"
  >
    <template #icon>
      <GitBranch class="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
    </template>
    <template #main>
      <span
        class="text-sm font-medium text-slate-800 dark:text-slate-100 truncate shrink-0 max-w-[16rem]"
      >
        {{ workflow.title || workflow.name }}
      </span>
      <span
        class="shrink-0 text-[11px] px-1 py-0 rounded border"
        :class="statusClass"
      >
        {{ statusText }}
      </span>
      <span
        class="min-w-0 max-w-[14rem] truncate font-mono text-sm text-slate-500 dark:text-slate-400"
      >
        {{ workflow.name }}
      </span>
      <span
        v-if="workflow.logId"
        class="shrink-0 font-mono text-sm text-slate-400"
      >
        #{{ workflow.logId }}
      </span>
    </template>
    <template #detail>
      <div
        class="flex min-w-0 items-center gap-2 text-slate-500 dark:text-slate-400"
      >
        <span class="shrink-0">{{ statusText }}</span>
        <span class="min-w-0 truncate font-mono">{{ workflow.name }}</span>
        <span v-if="workflow.logId" class="shrink-0 font-mono">
          #{{ workflow.logId }}
        </span>
        <a-button
          v-if="workflow.logId"
          type="text"
          class="inline-flex items-center !h-6 px-1"
          @click.stop="openWorkflow"
        >
          {{ t('agentChat.stageDetail') }}
        </a-button>
      </div>
    </template>
  </AgentTraceRow>
</template>

<script setup lang="ts">
import GitBranch from '~icons/lucide/git-branch'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MessageWorkflow } from '../types'
import AgentTraceRow from './AgentTraceRow.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  workflow: MessageWorkflow
  hasAsks?: boolean
}>()

const emit = defineEmits<{
  (e: 'action-view', data: any): void
}>()

const { t } = useI18n()

function openWorkflow() {
  if (!props.workflow.logId) return
  emit('action-view', {
    type: 'workflow',
    logId: props.workflow.logId,
    workflow: props.workflow,
  })
}

const statusText = computed(() => {
  if (props.workflow.status === 'success') return t('agentChat.workflowSuccess')
  if (props.workflow.status === 'failed') return t('agentChat.workflowFailed')
  if (props.workflow.status === 'paused') {
    // If the workflow has asks (user already answered), treat as completed
    if (props.hasAsks) return t('agentChat.workflowSuccess')
    return t('agentChat.workflowPaused')
  }
  if (props.workflow.status === 'cancelled')
    return t('agentChat.workflowCancelled')
  return t('agentChat.workflowRunning')
})

const statusClass = computed(() => {
  // paused + hasAsks is visually treated as success
  const isSuccessLike =
    props.workflow.status === 'success' ||
    (props.workflow.status === 'paused' && props.hasAsks)
  if (isSuccessLike) {
    return 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300'
  }
  if (props.workflow.status === 'failed') {
    return 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'
  }
  if (props.workflow.status === 'paused') {
    return 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-300'
  }
  if (props.workflow.status === 'cancelled') {
    return 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
  }
  return 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-900/20 dark:border-blue-800 dark:text-blue-300'
})
</script>
