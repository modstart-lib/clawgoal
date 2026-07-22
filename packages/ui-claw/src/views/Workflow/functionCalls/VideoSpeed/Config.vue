<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const speed = ref(1.0)

const speedPresets = [
  { label: '0.25x', value: 0.25 },
  { label: '0.5x', value: 0.5 },
  { label: '0.75x', value: 0.75 },
  { label: '1x', value: 1.0 },
  { label: '1.25x', value: 1.25 },
  { label: '1.5x', value: 1.5 },
  { label: '2x', value: 2.0 },
  { label: '3x', value: 3.0 },
]

watch(
  () => props.properties?.data,
  (d) => {
    speed.value = d?.speed ?? 1.0
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', { data: { speed: speed.value } })
}

function applyPreset(value: number) {
  speed.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoSpeed.speed') }}
    </div>
    <a-input-number
      v-model:value="speed"
      :min="0.1"
      :max="10"
      :step="0.1"
      :precision="2"
      :placeholder="$t('workflowNode.videoSpeed.customSpeed')"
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
  </div>
</template>
