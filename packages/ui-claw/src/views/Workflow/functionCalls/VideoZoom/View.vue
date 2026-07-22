<script setup lang="ts">
import { computed } from 'vue'
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'
import NodeViewInputFields from '@/components/workflow/editor/components/NodeViewInputFields.vue'
import NodeViewConfigFields from '@/components/workflow/editor/components/NodeViewConfigFields.vue'
import { i18n } from '@/locale'
const props = defineProps<{ node: any; properties: any }>()
const configItems = computed(() => {
  const d = props.properties?.data
  if (!d) return []
  return [
    {
      label: i18n.global.t('workflowNode.videoZoom.zoomFactor'),
      value: `${d.zoomFactor ?? 1.5}x`,
    },
    {
      label: i18n.global.t('workflowNode.videoZoom.center'),
      value: `(${d.cropX ?? -1}, ${d.cropY ?? -1})`,
    },
  ]
})
</script>

<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[260px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2">
      <NodeViewInputFields :properties="properties" />
    </div>
    <NodeViewConfigFields :items="configItems" />
  </div>
</template>
