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
  const items: { label: string; value: string }[] = []
  if (d.provider)
    items.push({
      label: i18n.global.t('workflowNode.textToImage.provider'),
      value:
        d.provider === 'openai'
          ? 'OpenAI'
          : d.provider === 'stablediffusion'
            ? 'Stable Diffusion'
            : i18n.global.t('workflowNode.textToImage.providerCustom'),
    })
  if (d.model)
    items.push({
      label: i18n.global.t('workflowNode.textToImage.model'),
      value: d.model,
    })
  items.push({
    label: i18n.global.t('workflowNode.textToImage.size'),
    value: `${d.width ?? 1024}x${d.height ?? 1024}`,
  })
  if (d.n && d.n > 1)
    items.push({
      label: i18n.global.t('workflowNode.textToImage.count'),
      value: String(d.n),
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
