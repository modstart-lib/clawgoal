<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { safeJsonParse } from '@/utils/utils'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()
const { t } = useI18n()

const segmentsJson = ref('[]')

watch(
  () => props.properties?.data,
  (d) => {
    segmentsJson.value = d?.segments
      ? JSON.stringify(d.segments, null, 2)
      : '[\n  { "start": 0, "end": 5000, "include": true }\n]'
  },
  { immediate: true }
)

function sync() {
  const segments = safeJsonParse(segmentsJson.value, [])
  emit('update:properties', {
    data: {
      segments: Array.isArray(segments) ? segments : [],
    },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ t('workflowNode.videoQuickCut.segments') }}
    </div>
    <div class="text-xs text-gray-400">
      {{ t('workflowNode.videoQuickCut.segmentFormat') }}
    </div>
    <a-textarea
      v-model:value="segmentsJson"
      :rows="5"
      placeholder='[{"start": 0, "end": 5000, "include": true}]'
      @change="sync"
    />
  </div>
</template>
