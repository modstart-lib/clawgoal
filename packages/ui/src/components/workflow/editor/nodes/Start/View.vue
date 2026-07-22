<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Clock, Zap, MousePointerClick } from 'lucide-vue-next'
import NodeViewHeader from '../../components/NodeViewHeader.vue'
import NodeViewInputFields from '../../components/NodeViewInputFields.vue'

const { t } = useI18n()
const props = defineProps<{ node: any; properties: any }>()

const triggerMode = computed(() => {
  return props.properties?.data?.triggerConfig?.mode || 'manual'
})

const triggerInfo = computed(() => {
  const config = props.properties?.data?.triggerConfig || {}
  switch (triggerMode.value) {
    case 'scheduled':
      return {
        icon: Clock,
        label: t('workflowEditor.triggerScheduled'),
        detail: config.cronExpression || '',
      }
    case 'event':
      return {
        icon: Zap,
        label: t('workflowEditor.triggerEvent'),
        detail: config.eventName || '',
      }
    default:
      return {
        icon: MousePointerClick,
        label: t('workflowEditor.triggerManual'),
        detail: '',
      }
  }
})
</script>

<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[220px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="px-3 pb-1">
      <div
        class="inline-flex items-center gap-1 text-[10px] text-gray-400 bg-gray-50 rounded px-1.5 py-0.5"
      >
        <component :is="triggerInfo.icon" class="w-3 h-3" aria-hidden="true" />
        <span>{{ triggerInfo.label }}</span>
        <span v-if="triggerInfo.detail" class="text-gray-300">·</span>
        <span v-if="triggerInfo.detail" class="font-mono">{{
          triggerInfo.detail
        }}</span>
      </div>
    </div>
    <div class="p-2 pt-1">
      <NodeViewInputFields
        :properties="properties"
        :empty-text="t('workflowEditor.startClickToSet')"
      />
    </div>
  </div>
</template>
