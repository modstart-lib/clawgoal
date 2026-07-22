<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const zoomFactor = ref(1.5)
const cropX = ref(-1)
const cropY = ref(-1)

const zoomPresets = [
  { label: '1.25x', value: 1.25 },
  { label: '1.5x', value: 1.5 },
  { label: '2x', value: 2.0 },
  { label: '3x', value: 3.0 },
]

watch(
  () => props.properties?.data,
  (d) => {
    zoomFactor.value = d?.zoomFactor ?? 1.5
    cropX.value = d?.cropX ?? -1
    cropY.value = d?.cropY ?? -1
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      zoomFactor: zoomFactor.value,
      cropX: cropX.value,
      cropY: cropY.value,
    },
  })
}

function applyPreset(value: number) {
  zoomFactor.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoZoom.zoomPresetLabel') }}
    </div>
    <a-input-number
      v-model:value="zoomFactor"
      :min="1.0"
      :max="10"
      :step="0.25"
      :precision="2"
      class="w-full"
      @change="sync"
    />
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in zoomPresets"
        :key="preset.value"
        size="small"
        :type="zoomFactor === preset.value ? 'primary' : 'default'"
        @click="applyPreset(preset.value)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoZoom.centerX') }}
    </div>
    <a-input-number
      v-model:value="cropX"
      :step="1"
      class="w-full"
      @change="sync"
    />

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoZoom.centerY') }}
    </div>
    <a-input-number
      v-model:value="cropY"
      :step="1"
      class="w-full"
      @change="sync"
    />
  </div>
</template>
