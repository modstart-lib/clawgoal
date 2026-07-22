<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import NodeViewHeader from '../../components/NodeViewHeader.vue'
import NodeInfoTag from '../../components/NodeInfoTag.vue'
import ModelViewer from '@/components/ModelViewer.vue'

const { t } = useI18n()
const props = defineProps<{ node: any; properties: any }>()

const outputs = computed(() => {
  const outs = props.properties?.outputs
  if (outs && Array.isArray(outs) && outs.length > 0) {
    return outs.map((o: any) => ({
      id: o.id,
      label: o.label || o.id,
    }))
  }
  return [
    { id: 'Text', label: t('workflowEditor.llmOutputText') },
    { id: 'Json', label: t('workflowEditor.llmOutputJson') },
  ]
})
</script>

<template>
  <div
    class="relative bg-white rounded-lg shadow-sm border border-gray-200 w-[220px]"
  >
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2 space-y-1">
      <ModelViewer
        v-if="properties?.data?.model"
        :value="properties.data.model"
        class="w-full"
      />
      <div v-else class="text-xs text-gray-400">
        {{ properties?.modelSlot ?? t('workflowEditor.llmNotConfigured') }}
      </div>
      <NodeInfoTag
        v-if="properties?.nodeInfo"
        :summary="properties.nodeInfo.summary"
        :details="properties.nodeInfo.details"
      />
    </div>
    <div class="pointer-events-none absolute bottom-0 right-4 top-[37px]">
      <div
        v-for="(output, index) in outputs"
        :key="output.id"
        class="absolute right-0 flex -translate-y-1/2 items-center justify-end"
        :style="{ top: `${((index + 1) * 100) / (outputs.length + 1)}%` }"
      >
        <span class="text-xs text-gray-500 truncate max-w-[100px]">{{
          output.label
        }}</span>
      </div>
    </div>
  </div>
</template>
