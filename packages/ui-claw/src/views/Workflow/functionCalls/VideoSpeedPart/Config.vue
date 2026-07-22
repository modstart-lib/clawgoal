<script setup lang="ts">
import { ref, watch } from 'vue'
import { safeJsonParse } from '@/utils/utils'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const speed = ref(5)
const timesJson = ref('[]')

const speedPresets = [
  { label: '2x', value: 2 },
  { label: '3x', value: 3 },
  { label: '4x', value: 4 },
  { label: '5x', value: 5 },
  { label: '6x', value: 6 },
  { label: '8x', value: 8 },
  { label: '10x', value: 10 },
]

watch(
  () => props.properties?.data,
  (d) => {
    speed.value = d?.speed ?? 5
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
  emit('update:properties', { data: { speed: speed.value, times } })
}

function applyPreset(value: number) {
  speed.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoSpeedPart.speed') }}
    </div>
    <a-input-number
      v-model:value="speed"
      :min="0.1"
      :max="10"
      :step="0.5"
      :precision="1"
      :placeholder="$t('workflowNode.videoSpeedPart.speed')"
      class="w-full"
      @change="sync"
    />
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in speedPresets"
        :key="preset.value"
        size="small"
        :type="speed === preset.value ? 'primary' : 'default'"
        @click="applyPreset(preset.value)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoSpeedPart.timeSegments') }}
    </div>
    <div class="text-xs text-gray-400">
      {{ $t('workflowNode.videoSpeedPart.timeSegmentFormat') }}
    </div>
    <a-textarea
      v-model:value="timesJson"
      :rows="4"
      placeholder='[{"startMs": 0, "endMs": 5000}]'
      @change="sync"
    />
  </div>
</template>
