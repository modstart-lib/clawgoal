<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'

const { t } = useI18n()
const props = defineProps<{ node: any; properties: any }>()

const serverDisplay = computed(() => {
  return props.properties?.data?.serverUrl || t('workflowEditor.notSet')
})

const toolDisplay = computed(() => {
  return props.properties?.data?.selectedTool || t('workflowEditor.notSet')
})

const argsCount = computed(() => {
  const args = props.properties?.data?.args
  if (args && typeof args === 'object') {
    const keys = Object.keys(args).filter(
      (k) => args[k] !== undefined && args[k] !== ''
    )
    return keys.length
  }
  return 0
})
</script>
<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[220px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2 text-xs text-gray-500 space-y-1">
      <div class="flex items-center gap-1">
        <span class="text-gray-400 w-12 shrink-0"
          >{{ t('workflowEditor.mcpServerLabel') }}:</span
        >
        <span class="truncate font-mono">{{ serverDisplay }}</span>
      </div>
      <div class="flex items-center gap-1">
        <span class="text-gray-400 w-12 shrink-0"
          >{{ t('workflowEditor.mcpToolLabel') }}:</span
        >
        <span class="truncate font-mono text-green-600">{{ toolDisplay }}</span>
      </div>
      <div v-if="argsCount > 0" class="text-[10px] text-gray-400">
        {{ t('workflowEditor.mcpArgsCount', { count: argsCount }) }}
      </div>
    </div>
  </div>
</template>
