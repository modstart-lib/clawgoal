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
      label: i18n.global.t('workflowNode.videoMergeImage.position'),
      value:
        d.position === 'end'
          ? i18n.global.t('workflowNode.videoMergeImage.positionEnd')
          : i18n.global.t('workflowNode.videoMergeImage.positionStart'),
    },
    {
      label: i18n.global.t('workflowNode.videoMergeImage.duration'),
      value: `${d.duration ?? 3}s`,
    },
    {
      label: i18n.global.t('workflowNode.videoMergeImage.animation'),
      value:
        d.animation === 'zoom'
          ? i18n.global.t('workflowNode.videoMergeImage.animationZoom')
          : i18n.global.t('workflowNode.videoMergeImage.animationNone'),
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
