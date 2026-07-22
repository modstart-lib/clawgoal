<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import GitBranch from '~icons/lucide/git-branch'
import type { AgentWorkflowSettingRecord } from '../../../api/agentWorkflowSetting'

const props = defineProps<{
  record: AgentWorkflowSettingRecord
  selected: boolean
}>()

const emit = defineEmits<{
  toggle: [workflowName: string]
}>()

const { t } = useI18n()

const sourceText = computed(() =>
  props.record.source === 'builtin'
    ? t('claw.agent.workflowSourceBuiltin')
    : t('claw.agent.workflowSourceUser')
)

const paramCount = computed(() => props.record.inputSchema?.length ?? 0)

function toggle() {
  emit('toggle', props.record.workflowName)
}
</script>

<template>
  <div
    class="flex cursor-pointer items-center gap-3 rounded-lg border bg-white p-3 transition-all hover:border-blue-200 hover:shadow-sm"
    :class="
      selected
        ? 'border-primary bg-primary/5 shadow-sm'
        : 'border-gray-100 dark:border-gray-700 dark:bg-gray-800'
    "
    role="button"
    tabindex="0"
    @click="toggle"
    @keydown.enter.prevent="toggle"
    @keydown.space.prevent="toggle"
  >
    <a-checkbox :checked="selected" @click.stop @change="toggle" />
    <div
      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-500 dark:bg-blue-900/30"
    >
      <GitBranch class="h-4 w-4" aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <div class="truncate text-sm font-semibold text-gray-800">
          {{ record.workflowTitle || record.workflowName }}
        </div>
        <a-tag
          class="shrink-0"
          :color="record.source === 'builtin' ? 'blue' : 'green'"
        >
          {{ sourceText }}
        </a-tag>
      </div>
      <div class="mt-1 flex items-center gap-2 text-xs text-gray-400">
        <span class="font-mono truncate">{{ record.workflowName }}</span>
        <span class="shrink-0">{{
          t('claw.agent.workflowParamCount', { count: paramCount })
        }}</span>
      </div>
    </div>
  </div>
</template>
