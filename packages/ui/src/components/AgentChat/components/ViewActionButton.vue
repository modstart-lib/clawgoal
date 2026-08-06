<template>
  <AgentTraceRow :clickable="true" @row-click="$emit('click')">
    <template #icon>
      <Eye class="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
    </template>
    <template #main>
      <span
        class="text-xs text-gray-700 dark:text-gray-300 font-medium truncate max-w-[18rem]"
      >
        {{ label }}
      </span>
      <ExternalLink
        class="w-3.5 h-3.5 text-blue-500 shrink-0"
        aria-hidden="true"
      />
    </template>
  </AgentTraceRow>
</template>

<script setup lang="ts">
import ExternalLink from '~icons/lucide/external-link'
import Eye from '~icons/lucide/eye'
import AgentTraceRow from './AgentTraceRow.vue'

defineProps<{
  label: string
}>()

defineEmits<{
  (e: 'click'): void
}>()
</script>
