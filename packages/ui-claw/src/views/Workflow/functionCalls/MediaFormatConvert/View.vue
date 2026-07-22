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
  const items: { label: string; value: string | number }[] = []
  if (d.targetFormat)
    items.push({
      label: i18n.global.t('workflowNode.mediaFormatConvert.format'),
      value: d.targetFormat,
    })
  if (d.videoCodec)
    items.push({
      label: i18n.global.t('workflowNode.mediaFormatConvert.videoCodec'),
      value: d.videoCodec,
    })
  if (d.audioCodec)
    items.push({
      label: i18n.global.t('workflowNode.mediaFormatConvert.audioCodec'),
      value: d.audioCodec,
    })
  if (d.lossless)
    items.push({
      label: i18n.global.t('workflowNode.mediaFormatConvert.lossless'),
      value: i18n.global.t('workflowNode.common.yes'),
    })
  return items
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
