<template>
  <AgentTraceRow
    v-bind="$attrs"
    test-id="agent-chat-review-card"
    :expandable="true"
  >
    <template #icon>
      <ClipboardCheck
        class="w-4 h-4 text-amber-600 shrink-0"
        aria-hidden="true"
      />
    </template>
    <template #main>
      <span
        class="text-xs font-medium text-slate-800 dark:text-slate-100 truncate shrink-0 max-w-[16rem]"
      >
        {{ review.title }}
      </span>
      <span
        class="text-[11px] px-1 py-0 rounded border whitespace-nowrap shrink-0"
        :class="statusClass"
      >
        {{ statusText }}
      </span>
      <span
        v-if="review.diffStat"
        class="min-w-0 max-w-[10rem] truncate font-mono text-xs text-amber-600 dark:text-amber-400"
      >
        {{ review.diffStat }}
      </span>
    </template>
    <template #detail>
      <div class="space-y-1 text-slate-500 dark:text-slate-400">
        <div class="flex min-w-0 items-center gap-2">
          <span class="shrink-0">{{ statusText }}</span>
          <span v-if="review.diffStat" class="min-w-0 truncate font-mono">
            {{ review.diffStat }}
          </span>
        </div>
        <div v-if="review.summary" class="break-words">
          {{ review.summary }}
        </div>
        <a-button
          type="text"
          class="inline-flex items-center !h-6 px-1"
          @click.stop="
            $emit('action-view', { type: 'review', auditId: review.id, review })
          "
        >
          {{ t('agentChat.stageDetail') }}
        </a-button>
      </div>
    </template>
  </AgentTraceRow>
</template>

<script setup lang="ts">
import ClipboardCheck from '~icons/lucide/clipboard-check'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MessageReview } from '../types'
import AgentTraceRow from './AgentTraceRow.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  review: MessageReview
}>()

defineEmits<{
  (e: 'action-view', data: any): void
}>()

const { t } = useI18n()

const statusText = computed(() => {
  if (props.review.status === 'approved') return t('agentChat.reviewApproved')
  if (props.review.status === 'rejected') return t('agentChat.reviewRejected')
  if (props.review.status === 'cancelled') return t('agentChat.reviewCancelled')
  return t('agentChat.reviewPending')
})

const statusClass = computed(() => {
  if (props.review.status === 'approved') {
    return 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300'
  }
  if (props.review.status === 'rejected') {
    return 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'
  }
  if (props.review.status === 'cancelled') {
    return 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
  }
  return 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-300'
})
</script>
