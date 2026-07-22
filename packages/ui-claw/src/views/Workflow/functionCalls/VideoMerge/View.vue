<script setup lang="ts">
import { computed } from 'vue'
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'
import NodeViewInputFields from '@/components/workflow/editor/components/NodeViewInputFields.vue'
import NodeViewConfigFields from '@/components/workflow/editor/components/NodeViewConfigFields.vue'
import { i18n } from '@/locale'
const props = defineProps<{ node: any; properties: any }>()
const transitionLabels: Record<string, string> = {
  none: i18n.global.t('workflowNode.videoMerge.transitionNone'),
  fade: i18n.global.t('workflowNode.videoMerge.transitionFade'),
  wipeleft: i18n.global.t('workflowNode.videoMerge.transitionWipeLeft'),
  wiperight: i18n.global.t('workflowNode.videoMerge.transitionWipeRight'),
  slideleft: i18n.global.t('workflowNode.videoMerge.transitionSlideLeft'),
  slideright: i18n.global.t('workflowNode.videoMerge.transitionSlideRight'),
  dissolve: i18n.global.t('workflowNode.videoMerge.transitionDissolve'),
}
const configItems = computed(() => {
  const d = props.properties?.data
  if (!d) return []
  const items: { label: string; value: string | number }[] = [
    {
      label: i18n.global.t('workflowNode.videoMerge.transition'),
      value:
        transitionLabels[d.transitionEffect] ||
        d.transitionEffect ||
        transitionLabels.none,
    },
  ]
  if (d.transitionEffect && d.transitionEffect !== 'none') {
    items.push({
      label: i18n.global.t('workflowNode.videoMerge.duration'),
      value: `${d.transitionDuration ?? 500}ms`,
    })
  }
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
