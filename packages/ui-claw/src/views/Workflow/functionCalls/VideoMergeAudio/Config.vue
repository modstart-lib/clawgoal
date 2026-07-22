<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const volume = ref(50)
const loopAudio = ref(true)
const fadeInTime = ref(3000)
const fadeOutTime = ref(2000)

const volumePresets = [
  { label: '10%', value: 10 },
  { label: '20%', value: 20 },
  { label: '50%', value: 50 },
  { label: '100%', value: 100 },
  { label: '200%', value: 200 },
]

watch(
  () => props.properties?.data,
  (d) => {
    volume.value = d?.volume ?? 50
    loopAudio.value = d?.loopAudio ?? true
    fadeInTime.value = d?.fadeInTime ?? 3000
    fadeOutTime.value = d?.fadeOutTime ?? 2000
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      volume: volume.value,
      loopAudio: loopAudio.value,
      fadeInTime: fadeInTime.value,
      fadeOutTime: fadeOutTime.value,
    },
  })
}

function applyPreset(value: number) {
  volume.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoMergeAudio.volumePercent') }}
    </div>
    <div class="flex items-center gap-2">
      <a-input-number
        v-model:value="volume"
        :min="1"
        :max="500"
        :step="10"
        class="w-24"
        @change="sync"
      />
    </div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in volumePresets"
        :key="preset.value"
        size="small"
        :type="volume === preset.value ? 'primary' : 'default'"
        @click="applyPreset(preset.value)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="flex items-center gap-2 mt-1">
      <a-checkbox v-model:checked="loopAudio" @change="sync">{{
        $t('workflowNode.videoMergeAudio.loop')
      }}</a-checkbox>
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMergeAudio.fadeIn') }}
    </div>
    <a-input-number
      v-model:value="fadeInTime"
      :min="0"
      :step="500"
      class="w-full"
      @change="sync"
    />

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMergeAudio.fadeOut') }}
    </div>
    <a-input-number
      v-model:value="fadeOutTime"
      :min="0"
      :step="500"
      class="w-full"
      @change="sync"
    />
  </div>
</template>
