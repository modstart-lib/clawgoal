<template>
  <div
    v-bind="$attrs"
    data-testid="agent-chat-review-card"
    class="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30 overflow-hidden cursor-pointer hover:border-amber-300 dark:hover:border-amber-600"
    @click="
      $emit('action-view', { type: 'review', auditId: review.id, review })
    "
  >
    <div class="flex items-start gap-3 px-3 py-2.5">
      <div
        class="shrink-0 h-8 w-8 rounded-md bg-white dark:bg-slate-800 border border-amber-100 dark:border-amber-800 flex items-center justify-center"
      >
        <ClipboardCheck class="w-4 h-4 text-amber-600" aria-hidden="true" />
      </div>
      <div class="flex-1 min-w-0 flex flex-col gap-0.5 justify-center py-0.5">
        <span
          class="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate leading-tight"
        >
          {{ review.title }}
        </span>
        <span
          v-if="review.diffStat"
          class="font-mono text-xs text-amber-600 dark:text-amber-400 leading-tight"
        >
          {{ review.diffStat }}
        </span>
      </div>
      <div class="flex flex-col items-end gap-1 shrink-0">
        <span
          class="text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap"
          :class="statusClass"
        >
          {{ statusText }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ClipboardCheck from '~icons/lucide/clipboard-check'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MessageReview } from '../types'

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
