<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'

defineProps<{ node: any; properties: any }>()

const { t } = useI18n()
</script>

<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[260px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2 text-xs text-gray-500 line-clamp-3 whitespace-pre-wrap">
      {{
        Array.isArray(properties?.data?.outputs)
          ? t('workflowEditor.chatOutputCount', {
              n: properties.data.outputs.length,
            })
          : t('workflowEditor.chatOutputDefault')
      }}
    </div>
  </div>
</template>
