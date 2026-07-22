<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const normalizationPercentage = ref(100)

const percentagePresets = [
  { label: '25%', value: 25 },
  { label: '50%', value: 50 },
  { label: '75%', value: 75 },
  { label: '100%', value: 100 },
]

watch(
  () => props.properties?.data,
  (d) => {
    normalizationPercentage.value = d?.normalizationPercentage ?? 100
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: { normalizationPercentage: normalizationPercentage.value },
  })
}

function applyPreset(value: number) {
  normalizationPercentage.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500 mb-1">
      {{ $t('workflowNode.audioNormal.normalizationLevel') }}
    </div>
    <div class="flex items-center gap-2">
      <a-slider
        v-model:value="normalizationPercentage"
        :min="0"
        :max="100"
        :step="1"
        class="flex-1"
        @change="sync"
      />
      <span class="text-xs w-10 text-right"
        >{{ normalizationPercentage }}%</span
      >
    </div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in percentagePresets"
        :key="preset.value"
        size="small"
        :type="normalizationPercentage === preset.value ? 'primary' : 'default'"
        @click="applyPreset(preset.value)"
        >{{ preset.label }}</a-button
      >
    </div>
  </div>
</template>
