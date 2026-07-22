<script setup lang="ts">
import { computed } from 'vue'
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'
import NodeViewInputFields from '@/components/workflow/editor/components/NodeViewInputFields.vue'
import NodeViewConfigFields from '@/components/workflow/editor/components/NodeViewConfigFields.vue'
import { i18n } from '@/locale'
const props = defineProps<{ node: any; properties: any }>()
const fillModeLabels: Record<string, string> = {
  black: i18n.global.t('workflowNode.videoSizeConvert.fillBlack'),
  blur: i18n.global.t('workflowNode.videoSizeConvert.fillBlur'),
  crop: i18n.global.t('workflowNode.videoSizeConvert.fillCrop'),
  stretch: i18n.global.t('workflowNode.videoSizeConvert.fillStretch'),
}
const configItems = computed(() => {
  const d = props.properties?.data
  if (!d) return []
  return [
    {
      label: i18n.global.t('workflowNode.videoSizeConvert.size'),
      value: `${d.targetWidth ?? 1920}x${d.targetHeight ?? 1080}`,
    },
    {
      label: i18n.global.t('workflowNode.videoSizeConvert.fillMode'),
      value: fillModeLabels[d.fillMode] || d.fillMode || fillModeLabels.black,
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
