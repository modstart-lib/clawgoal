<script setup lang="ts">
import { ref, watch } from 'vue'
import { safeJsonParse } from '@/utils/utils'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const action = ref<'keep' | 'remove'>('keep')
const timesJson = ref('[]')

watch(
  () => props.properties?.data,
  (d) => {
    action.value = d?.action || 'keep'
    timesJson.value = d?.times ? JSON.stringify(d.times, null, 2) : '[]'
  },
  { immediate: true }
)

function sync() {
  let times: any[] = []
  try {
    times = safeJsonParse(timesJson.value, [])
  } catch {
    // ignore invalid json
  }
  emit('update:properties', { data: { action: action.value, times } })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoKeepPart.action') }}
    </div>
    <a-radio-group v-model:value="action" @change="sync">
      <a-radio value="remove">{{
        $t('workflowNode.videoKeepPart.actionRemove')
      }}</a-radio>
      <a-radio value="keep">{{
        $t('workflowNode.videoKeepPart.actionKeep')
      }}</a-radio>
    </a-radio-group>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoKeepPart.timeSegments') }}
    </div>
    <div class="text-xs text-gray-400">
      {{ $t('workflowNode.videoKeepPart.timeSegmentFormat') }}
    </div>
    <a-textarea
      v-model:value="timesJson"
      :rows="4"
      placeholder='[{"startMs": 0, "endMs": 5000}]'
      @change="sync"
    />
  </div>
</template>
